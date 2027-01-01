"use strict";

const { createClient } = require("@supabase/supabase-js");
const crypto = require("crypto");

const now = () => new Date().toISOString();
const clean = (v, max = 300) => String(v ?? "").trim().slice(0, max);
const newId = () => crypto.randomUUID();

function send(res, status, data) {
  res.setHeader("Cache-Control", "no-store");
  return res.status(status).json(data);
}

function getBody(req) {
  if (!req.body) return {};
  if (typeof req.body === "string") {
    try { return JSON.parse(req.body); } catch { return {}; }
  }
  return req.body;
}

function getPath(req) {
  if (Array.isArray(req.query?.path)) return req.query.path;
  if (typeof req.query?.path === "string") return [req.query.path];

  return new URL(req.url, "http://localhost").pathname
    .replace(/^\/api\/finance\/?/, "")
    .split("/")
    .filter(Boolean);
}

async function rows(client, table, limit = 500) {
  const { data, error } = await client.from(table)
    .select("*")
    .is("deleted_at", null)
    .order("created_at", { ascending: false })
    .limit(limit);

  if (error) throw error;
  return data || [];
}

async function enrich(client, transactions) {
  const [accounts, categories] = await Promise.all([
    rows(client, "finance_accounts"),
    rows(client, "finance_categories")
  ]);

  const accountMap = new Map(accounts.map(x => [x.id, x.name]));
  const categoryMap = new Map(categories.map(x => [x.id, x.name]));

  return transactions.map(t => ({
    ...t,
    account_name: accountMap.get(t.account_id) || null,
    from_account_name: accountMap.get(t.from_account_id) || null,
    to_account_name: accountMap.get(t.to_account_id) || null,
    category_name: categoryMap.get(t.category_id) || null
  }));
}

function validateTransaction(input, current = {}) {
  const v = { ...current, ...input };
  const type = clean(v.transaction_type, 20);
  const amount = Number(v.amount_paisa);
  const date = clean(v.transaction_date, 10);
  const status = clean(v.status || "posted", 20);
  const source = clean(v.source || "manual", 20);

  if (!["income", "expense", "transfer"].includes(type))
    return "Invalid transaction type.";

  if (!Number.isSafeInteger(amount) || amount <= 0)
    return "Amount must be a positive integer in paisa.";

  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) ||
      Number.isNaN(Date.parse(date + "T00:00:00Z")) ||
      new Date(date + "T00:00:00Z").toISOString().slice(0, 10) !== date)
    return "Invalid transaction date.";

  if (!["posted", "pending", "cancelled"].includes(status))
    return "Invalid transaction status.";

  if (!["manual", "csv", "recurring", "system"].includes(source))
    return "Invalid transaction source.";

  return {
    transaction_type: type,
    amount_paisa: amount,
    currency: "NPR",
    account_id: type === "transfer" ? null : clean(v.account_id, 100),
    from_account_id: type === "transfer" ? clean(v.from_account_id, 100) : null,
    to_account_id: type === "transfer" ? clean(v.to_account_id, 100) : null,
    category_id: type === "transfer" ? null : clean(v.category_id, 100) || null,
    description: clean(v.description, 200),
    notes: clean(v.notes, 4000),
    transaction_date: date,
    status,
    source
  };
}

async function validateReferences(client, record) {
  if (record.transaction_type === "transfer") {
    if (!record.from_account_id || !record.to_account_id ||
        record.from_account_id === record.to_account_id)
      return "Choose two different transfer accounts.";

    const { data, error } = await client.from("finance_accounts")
      .select("id")
      .in("id", [record.from_account_id, record.to_account_id])
      .eq("is_active", true)
      .is("deleted_at", null);

    if (error) throw error;
    if ((data || []).length !== 2)
      return "Both transfer accounts must be active.";

    return null;
  }

  if (!record.account_id) return "Choose an account.";

  const { data: account, error: accountError } = await client
    .from("finance_accounts")
    .select("id")
    .eq("id", record.account_id)
    .eq("is_active", true)
    .is("deleted_at", null)
    .maybeSingle();

  if (accountError) throw accountError;
  if (!account) return "Choose an active account.";

  if (record.category_id) {
    const { data: category, error } = await client.from("finance_categories")
      .select("id")
      .eq("id", record.category_id)
      .eq("category_type", record.transaction_type)
      .is("deleted_at", null)
      .maybeSingle();

    if (error) throw error;
    if (!category) return "Choose a valid category.";
  }

  return null;
}

function balance(account, transactions) {
  let value = Number(account.opening_balance_paisa || 0);

  for (const t of transactions) {
    if (t.status !== "posted") continue;

    if (t.account_id === account.id && t.transaction_type === "income")
      value += Number(t.amount_paisa || 0);

    if (t.account_id === account.id && t.transaction_type === "expense")
      value -= Number(t.amount_paisa || 0);

    if (t.to_account_id === account.id && t.transaction_type === "transfer")
      value += Number(t.amount_paisa || 0);

    if (t.from_account_id === account.id && t.transaction_type === "transfer")
      value -= Number(t.amount_paisa || 0);
  }

  return value;
}

module.exports = async function handler(req, res) {
  if (!["GET", "POST", "PUT", "DELETE"].includes(req.method)) {
    res.setHeader("Allow", "GET, POST, PUT, DELETE");
    return send(res, 405, { error: "Method not allowed." });
  }

  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_PUBLISHABLE_KEY;
  const authorization = req.headers.authorization || "";
  const match = authorization.match(/^Bearer\s+(.+)$/i);

  if (!url || !key)
    return send(res, 503, { error: "Supabase cloud configuration is missing." });

  if (!match)
    return send(res, 401, { error: "Please sign in first." });

  const token = match[1];

  const client = createClient(url, key, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
      detectSessionInUrl: false
    },
    global: {
      headers: { Authorization: `Bearer ${token}` }
    }
  });

  try {
    const { data: authData, error: authError } = await client.auth.getUser(token);
    const user = authData?.user;

    if (authError || !user?.id)
      return send(res, 401, { error: "Session expired. Please sign in again." });

    const [resource, recordId] = getPath(req);
    const input = getBody(req);

    // DASHBOARD
    if (resource === "dashboard" && !recordId && req.method === "GET") {
      const [accounts, transactions] = await Promise.all([
        rows(client, "finance_accounts"),
        rows(client, "finance_transactions")
      ]);

      const today = new Date();
      const monthStart = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-01`;
      const monthEnd = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(new Date(today.getFullYear(), today.getMonth() + 1, 0).getDate()).padStart(2, "0")}`;

      const from = clean(req.query.from, 10) || monthStart;
      const to = clean(req.query.to, 10) || monthEnd;

      if (!/^\d{4}-\d{2}-\d{2}$/.test(from) ||
          !/^\d{4}-\d{2}-\d{2}$/.test(to) || from > to)
        return send(res, 400, { error: "Invalid date range." });

      const posted = transactions.filter(t =>
        t.status === "posted" &&
        t.transaction_date >= from &&
        t.transaction_date <= to
      );

      const income = posted
        .filter(t => t.transaction_type === "income")
        .reduce((s, t) => s + Number(t.amount_paisa || 0), 0);

      const expense = posted
        .filter(t => t.transaction_type === "expense")
        .reduce((s, t) => s + Number(t.amount_paisa || 0), 0);

      const accountRows = accounts.map(a => ({
        ...a,
        balance_paisa: balance(a, transactions)
      }));

      const recent = [...transactions]
        .sort((a, b) =>
          String(b.transaction_date).localeCompare(String(a.transaction_date)) ||
          String(b.created_at).localeCompare(String(a.created_at))
        )
        .slice(0, 10);

      return send(res, 200, {
        period: { from, to, default_period: !req.query.from && !req.query.to },
        totals: {
          balance_paisa: accountRows.reduce((s, a) => s + a.balance_paisa, 0),
          income_paisa: income,
          expense_paisa: expense,
          net_cashflow_paisa: income - expense
        },
        accounts: accountRows,
        recent_transactions: await enrich(client, recent)
      });
    }

    // ACCOUNTS
    if (resource === "accounts" && !recordId && req.method === "GET") {
      const [accounts, transactions] = await Promise.all([
        rows(client, "finance_accounts"),
        rows(client, "finance_transactions")
      ]);

      return send(res, 200, accounts.map(a => ({
        ...a,
        balance_paisa: balance(a, transactions)
      })));
    }

    if (resource === "accounts" && !recordId && req.method === "POST") {
      const name = clean(input.name, 80);
      const type = clean(input.account_type, 20);
      const opening = Number(input.opening_balance_paisa ?? 0);

      if (!name) return send(res, 400, { error: "Account name is required." });
      if (!["cash", "bank", "savings", "wallet", "other"].includes(type))
        return send(res, 400, { error: "Invalid account type." });
      if (!Number.isSafeInteger(opening))
        return send(res, 400, { error: "Invalid opening balance." });

      const record = {
        id: newId(),
        user_id: user.id,
        name,
        account_type: type,
        institution: clean(input.institution, 60) || null,
        account_number: clean(input.account_number, 40) || null,
        currency: "NPR",
        opening_balance_paisa: opening,
        is_active: true,
        created_at: now(),
        updated_at: now()
      };

      const { data, error } = await client.from("finance_accounts")
        .insert(record).select().single();

      if (error) throw error;
      return send(res, 201, { ...data, balance_paisa: opening });
    }

    if (resource === "accounts" && recordId && req.method === "PUT") {
      const updates = {};

      if (input.name !== undefined) updates.name = clean(input.name, 80);
      if (input.account_type !== undefined) updates.account_type = clean(input.account_type, 20);
      if (input.institution !== undefined) updates.institution = clean(input.institution, 60) || null;
      if (input.account_number !== undefined) updates.account_number = clean(input.account_number, 40) || null;
      if (input.opening_balance_paisa !== undefined)
        updates.opening_balance_paisa = Number(input.opening_balance_paisa);

      if (updates.name !== undefined && !updates.name)
        return send(res, 400, { error: "Account name is required." });

      if (updates.account_type !== undefined &&
          !["cash", "bank", "savings", "wallet", "other"].includes(updates.account_type))
        return send(res, 400, { error: "Invalid account type." });

      if (updates.opening_balance_paisa !== undefined &&
          !Number.isSafeInteger(updates.opening_balance_paisa))
        return send(res, 400, { error: "Invalid opening balance." });

      updates.updated_at = now();

      const { data, error } = await client.from("finance_accounts")
        .update(updates)
        .eq("id", recordId)
        .is("deleted_at", null)
        .select()
        .maybeSingle();

      if (error) throw error;
      return data ? send(res, 200, data) :
        send(res, 404, { error: "Account not found." });
    }

    if (resource === "accounts" && recordId && req.method === "DELETE") {
      const date = now();

      const { data, error } = await client.from("finance_accounts")
        .update({ is_active: false, deleted_at: date, updated_at: date })
        .eq("id", recordId)
        .is("deleted_at", null)
        .select("id")
        .maybeSingle();

      if (error) throw error;
      return data ? send(res, 200, { ok: true, archived: true, id: recordId }) :
        send(res, 404, { error: "Account not found." });
    }

    // CATEGORIES
    if (resource === "categories" && !recordId && req.method === "GET") {
      let query = client.from("finance_categories")
        .select("*")
        .is("deleted_at", null);

      const type = clean(req.query.type, 20);

      if (type) {
        if (!["income", "expense"].includes(type))
          return send(res, 400, { error: "Invalid category type." });
        query = query.eq("category_type", type);
      }

      const { data, error } = await query
        .order("is_default", { ascending: false })
        .order("name");

      if (error) throw error;
      return send(res, 200, data || []);
    }

    if (resource === "categories" && !recordId && req.method === "POST") {
      const name = clean(input.name, 60);
      const type = clean(input.category_type, 20);

      if (!name) return send(res, 400, { error: "Category name is required." });
      if (!["income", "expense"].includes(type))
        return send(res, 400, { error: "Invalid category type." });

      const record = {
        id: newId(),
        user_id: user.id,
        name,
        category_type: type,
        color: clean(input.color, 30) || null,
        icon: clean(input.icon, 40) || null,
        is_default: false,
        created_at: now(),
        updated_at: now()
      };

      const { data, error } = await client.from("finance_categories")
        .insert(record).select().single();

      if (error) {
        if (error.code === "23505")
          return send(res, 409, { error: "This category already exists." });
        throw error;
      }

      return send(res, 201, data);
    }

    if (resource === "categories" && recordId && req.method === "PUT") {
      const updates = { updated_at: now() };

      if (input.name !== undefined) updates.name = clean(input.name, 60);
      if (input.category_type !== undefined) updates.category_type = clean(input.category_type, 20);
      if (input.color !== undefined) updates.color = clean(input.color, 30) || null;
      if (input.icon !== undefined) updates.icon = clean(input.icon, 40) || null;

      if (updates.name !== undefined && !updates.name)
        return send(res, 400, { error: "Category name is required." });

      if (updates.category_type !== undefined &&
          !["income", "expense"].includes(updates.category_type))
        return send(res, 400, { error: "Invalid category type." });

      const { data, error } = await client.from("finance_categories")
        .update(updates)
        .eq("id", recordId)
        .eq("is_default", false)
        .is("deleted_at", null)
        .select()
        .maybeSingle();

      if (error) throw error;
      return data ? send(res, 200, data) :
        send(res, 404, { error: "Category not found or cannot be edited." });
    }

    if (resource === "categories" && recordId && req.method === "DELETE") {
      const date = now();

      const { data, error } = await client.from("finance_categories")
        .update({ deleted_at: date, updated_at: date })
        .eq("id", recordId)
        .eq("is_default", false)
        .is("deleted_at", null)
        .select("id")
        .maybeSingle();

      if (error) throw error;
      return data ? send(res, 200, { ok: true, archived: true, id: recordId }) :
        send(res, 404, { error: "Category not found or cannot be archived." });
    }

    // TRANSACTIONS
    if (resource === "transactions" && !recordId && req.method === "GET") {
      let query = client.from("finance_transactions")
        .select("*")
        .is("deleted_at", null);

      const type = clean(req.query.type, 20);
      const accountId = clean(req.query.account_id, 100);
      const categoryId = clean(req.query.category_id, 100);
      const from = clean(req.query.from, 10);
      const to = clean(req.query.to, 10);
      const limit = Math.min(Math.max(Number(req.query.limit) || 100, 1), 500);

      if (type) query = query.eq("transaction_type", type);
      if (categoryId) query = query.eq("category_id", categoryId);
      if (from) query = query.gte("transaction_date", from);
      if (to) query = query.lte("transaction_date", to);

      if (accountId) {
        query = query.or(
          `account_id.eq.${accountId},from_account_id.eq.${accountId},to_account_id.eq.${accountId}`
        );
      }

      const { data, error } = await query
        .order("transaction_date", { ascending: false })
        .order("created_at", { ascending: false })
        .limit(limit);

      if (error) throw error;
      return send(res, 200, await enrich(client, data || []));
    }

    if (resource === "transactions" && !recordId && req.method === "POST") {
      const record = validateTransaction(input);
      if (typeof record === "string")
        return send(res, 400, { error: record });

      const referenceError = await validateReferences(client, record);
      if (referenceError)
        return send(res, 400, { error: referenceError });

      record.id = newId();
      record.user_id = user.id;
      record.created_at = now();
      record.updated_at = now();
      record.sync_version = 1;

      const { data, error } = await client.from("finance_transactions")
        .insert(record).select().single();

      if (error) throw error;
      const [result] = await enrich(client, [data]);
      return send(res, 201, result);
    }

    if (resource === "transactions" && recordId && req.method === "GET") {
      const { data, error } = await client.from("finance_transactions")
        .select("*")
        .eq("id", recordId)
        .is("deleted_at", null)
        .maybeSingle();

      if (error) throw error;
      if (!data) return send(res, 404, { error: "Transaction not found." });

      const [result] = await enrich(client, [data]);
      return send(res, 200, result);
    }

    if (resource === "transactions" && recordId && req.method === "PUT") {
      const { data: current, error: readError } = await client.from("finance_transactions")
        .select("*")
        .eq("id", recordId)
        .is("deleted_at", null)
        .maybeSingle();

      if (readError) throw readError;
      if (!current) return send(res, 404, { error: "Transaction not found." });

      const record = validateTransaction(input, current);
      if (typeof record === "string")
        return send(res, 400, { error: record });

      const referenceError = await validateReferences(client, record);
      if (referenceError)
        return send(res, 400, { error: referenceError });

      record.updated_at = now();
      record.sync_version = Number(current.sync_version || 1) + 1;

      const { data, error } = await client.from("finance_transactions")
        .update(record)
        .eq("id", recordId)
        .select()
        .single();

      if (error) throw error;

      const [result] = await enrich(client, [data]);
      return send(res, 200, result);
    }

    if (resource === "transactions" && recordId && req.method === "DELETE") {
      const date = now();

      const { data, error } = await client.from("finance_transactions")
        .update({ deleted_at: date, updated_at: date })
        .eq("id", recordId)
        .is("deleted_at", null)
        .select("id")
        .maybeSingle();

      if (error) throw error;
      return data ? send(res, 200, { ok: true, deleted: true, id: recordId }) :
        send(res, 404, { error: "Transaction not found." });
    }


    // BUDGETS
    if (resource === "budgets" && !recordId && req.method === "GET") {
      const [budgets, categories, transactions] = await Promise.all([
        rows(client, "finance_budgets"),
        rows(client, "finance_categories"),
        rows(client, "finance_transactions")
      ]);
      const categoryMap = new Map(categories.map(c => [c.id, c.name]));
      return send(res, 200, budgets.map(b => ({
        ...b,
        category_name: categoryMap.get(b.category_id) || "Unknown category",
        spent_paisa: transactions
          .filter(t => t.status === "posted" && t.transaction_type === "expense"
            && t.category_id === b.category_id
            && t.transaction_date >= b.start_date
            && (!b.end_date || t.transaction_date <= b.end_date))
          .reduce((sum, t) => sum + Number(t.amount_paisa || 0), 0)
      })));
    }

    if (resource === "budgets" && !recordId && req.method === "POST") {
      const amount = Number(input.amount_paisa);
      const period = clean(input.period || "monthly", 20);
      const start = clean(input.start_date, 10);
      const end = clean(input.end_date, 10) || null;
      const categoryId = clean(input.category_id, 100);
      if (!categoryId || !Number.isSafeInteger(amount) || amount <= 0 ||
          !["weekly", "monthly", "yearly"].includes(period) ||
          !/^\d{4}-\d{2}-\d{2}$/.test(start) ||
          (end && (!/^\d{4}-\d{2}-\d{2}$/.test(end) || end < start)))
        return send(res, 400, { error: "Enter a valid category, amount, period and date range." });

      const { data: category, error: categoryError } = await client.from("finance_categories")
        .select("id").eq("id", categoryId).eq("category_type", "expense")
        .is("deleted_at", null).maybeSingle();
      if (categoryError) throw categoryError;
      if (!category) return send(res, 400, { error: "Choose a valid expense category." });

      const timestamp = now();
      const record = {
        id: newId(), user_id: user.id, category_id: categoryId,
        amount_paisa: amount, period, start_date: start, end_date: end,
        created_at: timestamp, updated_at: timestamp, sync_version: 1
      };
      const { data, error } = await client.from("finance_budgets").insert(record).select().single();
      if (error) throw error;
      return send(res, 201, data);
    }

    if (resource === "budgets" && recordId && req.method === "PUT") {
      const { data: current, error: readError } = await client.from("finance_budgets")
        .select("*").eq("id", recordId).is("deleted_at", null).maybeSingle();
      if (readError) throw readError;
      if (!current) return send(res, 404, { error: "Budget not found." });

      const categoryId = input.category_id === undefined ? current.category_id : clean(input.category_id, 100);
      const amount = input.amount_paisa === undefined ? Number(current.amount_paisa) : Number(input.amount_paisa);
      const period = input.period === undefined ? current.period : clean(input.period, 20);
      const start = input.start_date === undefined ? current.start_date : clean(input.start_date, 10);
      const end = input.end_date === undefined ? current.end_date : (clean(input.end_date, 10) || null);

      if (!categoryId || !Number.isSafeInteger(amount) || amount <= 0 ||
          !["weekly", "monthly", "yearly"].includes(period) ||
          !/^\d{4}-\d{2}-\d{2}$/.test(start) || (end && (!/^\d{4}-\d{2}-\d{2}$/.test(end) || end < start)))
        return send(res, 400, { error: "Invalid budget details." });

      const { data: category, error: categoryError } = await client.from("finance_categories")
        .select("id").eq("id", categoryId).eq("category_type", "expense")
        .is("deleted_at", null).maybeSingle();
      if (categoryError) throw categoryError;
      if (!category) return send(res, 400, { error: "Choose a valid expense category." });

      const { data, error } = await client.from("finance_budgets")
        .update({ category_id: categoryId, amount_paisa: amount, period, start_date: start,
          end_date: end, updated_at: now(), sync_version: Number(current.sync_version || 1) + 1 })
        .eq("id", recordId).is("deleted_at", null).select().maybeSingle();
      if (error) throw error;
      return data ? send(res, 200, data) : send(res, 404, { error: "Budget not found." });
    }

    if (resource === "budgets" && recordId && req.method === "DELETE") {
      const timestamp = now();
      const { data, error } = await client.from("finance_budgets")
        .update({ deleted_at: timestamp, updated_at: timestamp })
        .eq("id", recordId).is("deleted_at", null).select("id").maybeSingle();
      if (error) throw error;
      return data ? send(res, 200, { ok: true, deleted: true, id: recordId }) :
        send(res, 404, { error: "Budget not found." });
    }

    // SAVINGS GOALS
    if (resource === "goals" && !recordId && req.method === "GET") {
      const { data, error } = await client.from("finance_savings_goals")
        .select("*").is("deleted_at", null).order("created_at", { ascending: false });
      if (error) throw error;
      return send(res, 200, data || []);
    }

    if (resource === "goals" && !recordId && req.method === "POST") {
      const name = clean(input.name, 100);
      const target = Number(input.target_amount_paisa);
      const saved = Number(input.saved_amount_paisa ?? 0);
      const targetDate = clean(input.target_date, 10) || null;
      const status = clean(input.status || "active", 20);
      if (!name || !Number.isSafeInteger(target) || target <= 0 ||
          !Number.isSafeInteger(saved) || saved < 0 ||
          !["active", "completed", "paused", "cancelled"].includes(status) ||
          (targetDate && !/^\d{4}-\d{2}-\d{2}$/.test(targetDate)))
        return send(res, 400, { error: "Enter valid savings goal details." });

      const timestamp = now();
      const record = {
        id: newId(), user_id: user.id, name, target_amount_paisa: target,
        saved_amount_paisa: saved, target_date: targetDate,
        notes: clean(input.notes, 4000), status,
        created_at: timestamp, updated_at: timestamp, sync_version: 1
      };
      const { data, error } = await client.from("finance_savings_goals").insert(record).select().single();
      if (error) throw error;
      return send(res, 201, data);
    }

    if (resource === "goals" && recordId && req.method === "PUT") {
      const { data: current, error: readError } = await client.from("finance_savings_goals")
        .select("*").eq("id", recordId).is("deleted_at", null).maybeSingle();
      if (readError) throw readError;
      if (!current) return send(res, 404, { error: "Savings goal not found." });

      const name = input.name === undefined ? current.name : clean(input.name, 100);
      const target = input.target_amount_paisa === undefined ? Number(current.target_amount_paisa) : Number(input.target_amount_paisa);
      const saved = input.saved_amount_paisa === undefined ? Number(current.saved_amount_paisa) : Number(input.saved_amount_paisa);
      const targetDate = input.target_date === undefined ? current.target_date : (clean(input.target_date, 10) || null);
      const status = input.status === undefined ? current.status : clean(input.status, 20);
      if (!name || !Number.isSafeInteger(target) || target <= 0 ||
          !Number.isSafeInteger(saved) || saved < 0 ||
          !["active", "completed", "paused", "cancelled"].includes(status) ||
          (targetDate && !/^\d{4}-\d{2}-\d{2}$/.test(targetDate)))
        return send(res, 400, { error: "Invalid savings goal details." });

      const { data, error } = await client.from("finance_savings_goals")
        .update({ name, target_amount_paisa: target, saved_amount_paisa: saved,
          target_date: targetDate, notes: input.notes === undefined ? current.notes : clean(input.notes, 4000),
          status, updated_at: now(), sync_version: Number(current.sync_version || 1) + 1 })
        .eq("id", recordId).is("deleted_at", null).select().maybeSingle();
      if (error) throw error;
      return data ? send(res, 200, data) : send(res, 404, { error: "Savings goal not found." });
    }

    if (resource === "goals" && recordId && req.method === "DELETE") {
      const timestamp = now();
      const { data, error } = await client.from("finance_savings_goals")
        .update({ deleted_at: timestamp, updated_at: timestamp })
        .eq("id", recordId).is("deleted_at", null).select("id").maybeSingle();
      if (error) throw error;
      return data ? send(res, 200, { ok: true, deleted: true, id: recordId }) :
        send(res, 404, { error: "Savings goal not found." });
    }

    return send(res, 404, { error: "Finance route not found." });

  } catch (error) {
    console.error("ANTEMA cloud finance error:", error);
    return send(res, 500, {
      error: "The cloud finance request failed. Check the server logs."
    });
  }
};