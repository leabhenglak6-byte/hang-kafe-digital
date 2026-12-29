import { Hono, type Context } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { createAuth } from "./auth";
import type { Env } from "./types";

type CatalogEnv = { Bindings: Env; Variables: { actorId: string } };
type Json = Record<string, unknown>;
type VariantInput = { id?: string; name: string; selling_price: number; cost_price: number | null; is_available: number };
type AssignmentInput = { modifier_group_id: string; display_order: number };

const api = new Hono<CatalogEnv>();
const now = () => new Date().toISOString();
const id = () => crypto.randomUUID();
const record = (value: unknown): value is Json => typeof value === "object" && value !== null && !Array.isArray(value);
const text = (value: unknown, max = 2000) => typeof value === "string" && value.trim().length > 0 && value.trim().length <= max ? value.trim() : null;
const optionalText = (value: unknown, max = 2000): string | null | undefined => value == null || value === "" ? null : text(value, max) ?? undefined;
const imageUrl = (value: unknown): string | null | undefined => {
  const candidate=optionalText(value,2048);
  if(candidate===null||candidate===undefined) return candidate;
  try { const parsed=new URL(candidate); return parsed.protocol === "https:" || parsed.protocol === "http:" ? candidate : undefined; } catch { return undefined; }
};
const boolInt = (value: unknown, fallback = 1) => value === undefined ? fallback : value === true || value === 1 ? 1 : value === false || value === 0 ? 0 : null;
const price = (value: unknown, optional = false): number | null => optional && (value === null || value === undefined || value === "") ? null : typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;
const jsonBody = async (c: Context<CatalogEnv>) => {
  try { const value: unknown = await c.req.json(); return record(value) ? value : null; } catch { return null; }
};
const fail = (c: Context<CatalogEnv>, message: string, status: ContentfulStatusCode = 400) => c.json({ error: message }, status);
const dbError = (c: Context<CatalogEnv>, error: unknown) => {
  const message = error instanceof Error ? error.message : "";
  if (/UNIQUE constraint failed/i.test(message)) return fail(c, "A record with that value already exists.", 409);
  if (/FOREIGN KEY constraint failed/i.test(message)) return fail(c, "A referenced record does not exist or is still in use.", 409);
  if (/CHECK constraint failed/i.test(message)) return fail(c, "The supplied values violate a data rule.", 400);
  return fail(c, "The catalog request could not be completed.", 500);
};

api.use("*", async (c, next) => {
  const requestPath = new URL(c.req.url).pathname;
  const isCatalogPath = /\/api\/(?:categories|revenue-groups|products|variants|modifier-groups|modifier-options)(?:\/|$)/.test(requestPath);
  if (!isCatalogPath) return next();
  const session = await createAuth(c.env).api.getSession({ headers: c.req.raw.headers });
  if (!session) return fail(c, "Authentication required.", 401);
  if (session.user.role !== "owner" && session.user.role !== "manager") return fail(c, "You do not have permission to manage the catalog.", 403);
  c.set("actorId", session.user.id);
  await next();
});

function parseVariant(value: unknown): VariantInput | null {
  if (!record(value)) return null;
  const name = text(value.name, 120);
  const selling = price(value.selling_price);
  const cost = price(value.cost_price, true);
  const available = boolInt(value.is_available);
  const variantId = value.id === undefined ? undefined : text(value.id, 100);
  if (!name || selling === null || cost === null && value.cost_price !== null && value.cost_price !== undefined && value.cost_price !== "" || available === null || value.id !== undefined && !variantId) return null;
  return { id: variantId, name, selling_price: selling, cost_price: cost, is_available: available };
}

function parseAssignments(value: unknown): AssignmentInput[] | null {
  if (!Array.isArray(value)) return null;
  const seen = new Set<string>();
  const parsed: AssignmentInput[] = [];
  for (const entry of value) {
    const groupId = typeof entry === "string" ? text(entry, 100) : record(entry) ? text(entry.modifier_group_id, 100) : null;
    const order = record(entry) && entry.display_order !== undefined ? entry.display_order : parsed.length;
    if (!groupId || seen.has(groupId) || typeof order !== "number" || !Number.isInteger(order) || order < 0) return null;
    seen.add(groupId);
    parsed.push({ modifier_group_id: groupId, display_order: order });
  }
  return parsed;
}

function parseGroup(body: Json) {
  const name = text(body.name, 120);
  const selection = body.selection_type;
  const required = boolInt(body.is_required, 0);
  const min = body.min_select === undefined ? (required ? 1 : 0) : body.min_select;
  const max = body.max_select === undefined ? 1 : body.max_select;
  const active = boolInt(body.is_active, 1);
  if (!name || (selection !== "single" && selection !== "multiple") || required === null || active === null || typeof min !== "number" || !Number.isInteger(min) || min < 0 || required === 1 && min < 1 || typeof max !== "number" || !Number.isInteger(max) || max < 1 || min > max || selection === "single" && max !== 1) return null;
  return { name, selection_type: selection, is_required: required, min_select: min, max_select: max, is_active: active };
}

// Categories
api.get("/categories", async (c) => {
  const result=await c.env.DB.prepare("SELECT * FROM categories ORDER BY name COLLATE NOCASE").all();
  return c.json({categories:result.results});
});
api.post("/categories", async (c) => {
  const body = await jsonBody(c); if (!body) return fail(c, "A JSON object is required.");
  const name = text(body.name, 120); if (!name) return fail(c, "Name is required (maximum 120 characters).");
  const description = optionalText(body.description, 2000), image = imageUrl(body.image_url), active = boolInt(body.is_active);
  if (description === undefined || image === undefined || active === null) return fail(c, "Invalid description, image URL, or active flag.");
  const idValue = id(), timestamp = now();
  try {
    await c.env.DB.prepare("INSERT INTO categories (id,name,description,image_url,is_active,created_at,updated_at) VALUES (?,?,?,?,?,?,?)").bind(idValue,name,description,image,active,timestamp,timestamp).run();
    return c.json({ category: { id: idValue,name,description,image_url: image,is_active: active,created_at: timestamp,updated_at: timestamp } }, 201);
  } catch (error) { return dbError(c, error); }
});
api.put("/categories/:id", async (c) => {
  const body = await jsonBody(c); if (!body) return fail(c, "A JSON object is required.");
  const name = text(body.name, 120); if (!name) return fail(c, "Name is required (maximum 120 characters).");
  const description = optionalText(body.description, 2000), image = imageUrl(body.image_url), active = boolInt(body.is_active);
  if (description === undefined || image === undefined || active === null) return fail(c, "Invalid description, image URL, or active flag.");
  const result = await c.env.DB.prepare("UPDATE categories SET name=?,description=?,image_url=?,is_active=?,updated_at=? WHERE id=?").bind(name,description,image,active,now(),c.req.param("id")).run();
  return result.meta.changes ? c.json({ ok: true }) : fail(c, "Category not found.", 404);
});
api.delete("/categories/:id", async (c) => {
  const categoryId = c.req.param("id");
  const used = await c.env.DB.prepare("SELECT 1 AS used FROM products WHERE category_id=? LIMIT 1").bind(categoryId).first();
  const result = used
    ? await c.env.DB.prepare("UPDATE categories SET is_active=0,updated_at=? WHERE id=?").bind(now(),categoryId).run()
    : await c.env.DB.prepare("DELETE FROM categories WHERE id=?").bind(categoryId).run();
  return result.meta.changes ? c.json({ ok: true, archived: Boolean(used) }) : fail(c, "Category not found.", 404);
});

// Revenue groups
api.get("/revenue-groups", async (c) => c.json({ revenue_groups: await c.env.DB.prepare("SELECT * FROM revenue_groups ORDER BY name COLLATE NOCASE").all().then((result) => result.results) }));
api.post("/revenue-groups", async (c) => {
  const body = await jsonBody(c); if (!body) return fail(c, "A JSON object is required.");
  const name = text(body.name, 120); if (!name) return fail(c, "Name is required (maximum 120 characters).");
  const description = optionalText(body.description, 2000), active = boolInt(body.is_active);
  if (description === undefined || active === null) return fail(c, "Invalid description or active flag.");
  const idValue=id(), timestamp=now();
  try { await c.env.DB.prepare("INSERT INTO revenue_groups (id,name,description,is_active,created_at,updated_at) VALUES (?,?,?,?,?,?)").bind(idValue,name,description,active,timestamp,timestamp).run(); return c.json({ revenue_group:{id:idValue,name,description,is_active:active,created_at:timestamp,updated_at:timestamp} },201); }
  catch(error){ return dbError(c,error); }
});
api.put("/revenue-groups/:id", async (c) => {
  const body=await jsonBody(c); if(!body) return fail(c,"A JSON object is required.");
  const name=text(body.name,120); if(!name) return fail(c,"Name is required (maximum 120 characters).");
  const description=optionalText(body.description,2000), active=boolInt(body.is_active); if(description===undefined||active===null) return fail(c,"Invalid description or active flag.");
  const result=await c.env.DB.prepare("UPDATE revenue_groups SET name=?,description=?,is_active=?,updated_at=? WHERE id=?").bind(name,description,active,now(),c.req.param("id")).run();
  return result.meta.changes?c.json({ok:true}):fail(c,"Revenue group not found.",404);
});
api.delete("/revenue-groups/:id", async (c) => {
  const revenueId=c.req.param("id"); const used=await c.env.DB.prepare("SELECT 1 AS used FROM products WHERE revenue_group_id=? LIMIT 1").bind(revenueId).first();
  const result=used?await c.env.DB.prepare("UPDATE revenue_groups SET is_active=0,updated_at=? WHERE id=?").bind(now(),revenueId).run():await c.env.DB.prepare("DELETE FROM revenue_groups WHERE id=?").bind(revenueId).run();
  return result.meta.changes?c.json({ok:true,archived:Boolean(used)}):fail(c,"Revenue group not found.",404);
});

function productFields(body: Json) {
  const categoryId=text(body.category_id,100), revenueId=optionalText(body.revenue_group_id,100), name=text(body.name,160);
  const sku=optionalText(body.sku,100), description=optionalText(body.description,4000), image=imageUrl(body.image_url), available=boolInt(body.is_available);
  if(!categoryId||revenueId===undefined||!name||sku===undefined||description===undefined||image===undefined||available===null) return null;
  return {category_id:categoryId,revenue_group_id:revenueId,name,sku,description,image_url:image,is_available:available};
}

// Products and atomic child-record writes
api.get("/products", async (c) => c.json({ products: (await c.env.DB.prepare("SELECT p.*,c.name AS category_name,rg.name AS revenue_group_name FROM products p JOIN categories c ON c.id=p.category_id LEFT JOIN revenue_groups rg ON rg.id=p.revenue_group_id ORDER BY p.name COLLATE NOCASE").all()).results }));
api.get("/products/:id", async (c) => {
  const product=await c.env.DB.prepare("SELECT p.*,c.name AS category_name,rg.name AS revenue_group_name FROM products p JOIN categories c ON c.id=p.category_id LEFT JOIN revenue_groups rg ON rg.id=p.revenue_group_id WHERE p.id=?").bind(c.req.param("id")).first();
  if(!product) return fail(c,"Product not found.",404);
  const [variants,groups]=await Promise.all([
    c.env.DB.prepare("SELECT * FROM product_variants WHERE product_id=? ORDER BY name COLLATE NOCASE").bind(c.req.param("id")).all(),
    c.env.DB.prepare("SELECT mg.*,pmg.display_order FROM product_modifier_groups pmg JOIN modifier_groups mg ON mg.id=pmg.modifier_group_id WHERE pmg.product_id=? ORDER BY pmg.display_order,mg.name").bind(c.req.param("id")).all(),
  ]);
  return c.json({product,variants:variants.results,modifier_groups:groups.results});
});

async function productStatements(db: D1Database, body: Json, productId: string, creating: boolean) {
  const fields=productFields(body); if(!fields) return { error:"Category and product name are required; prices and optional fields must be valid." };
  const variants=body.variants===undefined?undefined:Array.isArray(body.variants)?body.variants.map(parseVariant):null;
  if(variants===null||variants?.some((variant)=>!variant)) return {error:"Each variant needs a name and non-negative selling and cost prices."};
  for (const variant of variants ?? []) {
    if (variant?.id) {
      const existing=await db.prepare("SELECT product_id FROM product_variants WHERE id=?").bind(variant.id).first<{product_id:string}>();
      if (existing && (creating || existing.product_id !== productId)) return {error:"A variant ID can only be used by its existing product."};
    }
  }
  const assignments=body.modifier_groups===undefined?undefined:parseAssignments(body.modifier_groups);
  if(body.modifier_groups!==undefined&&assignments===null) return {error:"Modifier groups must be unique IDs or objects with a non-negative display_order."};
  const timestamp=now();
  const statements: D1PreparedStatement[]=[creating
    ? db.prepare("INSERT INTO products (id,category_id,revenue_group_id,name,sku,description,image_url,is_available,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)").bind(productId,fields.category_id,fields.revenue_group_id,fields.name,fields.sku,fields.description,fields.image_url,fields.is_available,timestamp,timestamp)
    : db.prepare("UPDATE products SET category_id=?,revenue_group_id=?,name=?,sku=?,description=?,image_url=?,is_available=?,updated_at=? WHERE id=?").bind(fields.category_id,fields.revenue_group_id,fields.name,fields.sku,fields.description,fields.image_url,fields.is_available,timestamp,productId)];
  if(variants) for(const variant of variants as VariantInput[]) statements.push(db.prepare("INSERT INTO product_variants (id,product_id,name,selling_price,cost_price,is_available,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,selling_price=excluded.selling_price,cost_price=excluded.cost_price,is_available=excluded.is_available,updated_at=excluded.updated_at WHERE product_variants.product_id=excluded.product_id").bind(variant.id??id(),productId,variant.name,variant.selling_price,variant.cost_price,variant.is_available,timestamp,timestamp));
  if(assignments) {
    statements.push(db.prepare("DELETE FROM product_modifier_groups WHERE product_id=?").bind(productId));
    for(const assignment of assignments) statements.push(db.prepare("INSERT INTO product_modifier_groups (id,product_id,modifier_group_id,display_order) VALUES (?,?,?,?)").bind(id(),productId,assignment.modifier_group_id,assignment.display_order));
  }
  return {fields, statements};
}
api.post("/products", async (c) => {
  const body=await jsonBody(c); if(!body) return fail(c,"A JSON object is required."); const productId=id();
  const prepared=await productStatements(c.env.DB,body,productId,true); if("error" in prepared) return fail(c,prepared.error);
  try { await c.env.DB.batch(prepared.statements); return c.json({product_id:productId,ok:true},201); } catch(error){ return dbError(c,error); }
});
api.put("/products/:id", async (c) => {
  const body=await jsonBody(c); if(!body) return fail(c,"A JSON object is required."); const productId=c.req.param("id");
  const exists=await c.env.DB.prepare("SELECT 1 FROM products WHERE id=?").bind(productId).first(); if(!exists) return fail(c,"Product not found.",404);
  const prepared=await productStatements(c.env.DB,body,productId,false); if("error" in prepared) return fail(c,prepared.error);
  try { await c.env.DB.batch(prepared.statements); return c.json({ok:true}); } catch(error){ return dbError(c,error); }
});
// Keep products and their references for receipts and future order history.
api.delete("/products/:id", async (c) => {
  const result=await c.env.DB.prepare("UPDATE products SET is_available=0,updated_at=? WHERE id=?").bind(now(),c.req.param("id")).run();
  return result.meta.changes?c.json({ok:true,archived:true}):fail(c,"Product not found.",404);
});

// Variants: deletion is a soft disable to keep existing product/order references intact.
api.post("/products/:id/variants", async (c) => {
  const productId=c.req.param("id"), body=await jsonBody(c); if(!body) return fail(c,"A JSON object is required.");
  const variant=parseVariant(body); if(!variant) return fail(c,"Variant name and non-negative prices are required.");
  const variantId=id(), timestamp=now();
  try { await c.env.DB.prepare("INSERT INTO product_variants (id,product_id,name,selling_price,cost_price,is_available,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?)").bind(variantId,productId,variant.name,variant.selling_price,variant.cost_price,variant.is_available,timestamp,timestamp).run(); return c.json({variant:{...variant,id:variantId,product_id:productId,created_at:timestamp,updated_at:timestamp}},201); }
  catch(error){ return dbError(c,error); }
});
api.put("/variants/:id", async (c) => {
  const body=await jsonBody(c); if(!body) return fail(c,"A JSON object is required."); const variant=parseVariant(body); if(!variant) return fail(c,"Variant name and non-negative prices are required.");
  const result=await c.env.DB.prepare("UPDATE product_variants SET name=?,selling_price=?,cost_price=?,is_available=?,updated_at=? WHERE id=?").bind(variant.name,variant.selling_price,variant.cost_price,variant.is_available,now(),c.req.param("id")).run();
  return result.meta.changes?c.json({ok:true}):fail(c,"Variant not found.",404);
});
api.delete("/variants/:id", async (c) => {
  const result=await c.env.DB.prepare("UPDATE product_variants SET is_available=0,updated_at=? WHERE id=?").bind(now(),c.req.param("id")).run();
  return result.meta.changes?c.json({ok:true,archived:true}):fail(c,"Variant not found.",404);
});

// Modifier groups and options
api.get("/modifier-groups", async (c) => {
  const groups=(await c.env.DB.prepare("SELECT * FROM modifier_groups ORDER BY name COLLATE NOCASE").all()).results;
  const options=(await c.env.DB.prepare("SELECT * FROM modifier_options ORDER BY group_id,name COLLATE NOCASE").all()).results;
  return c.json({modifier_groups:groups.map((group)=>({...group,options:options.filter((option)=>option.group_id===group.id)}))});
});
api.post("/modifier-groups", async (c) => {
  const body=await jsonBody(c); if(!body) return fail(c,"A JSON object is required."); const group=parseGroup(body); if(!group) return fail(c,"Provide a valid name, selection_type, and selection limits.");
  const groupId=id(), timestamp=now();
  try {
    const statements=[c.env.DB.prepare("INSERT INTO modifier_groups (id,name,selection_type,is_required,min_select,max_select,is_active,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)").bind(groupId,group.name,group.selection_type,group.is_required,group.min_select,group.max_select,group.is_active,timestamp,timestamp)];
    if(body.options!==undefined) {
      if(!Array.isArray(body.options)) return fail(c,"Options must be an array.");
      for(const option of body.options) { const optionName=record(option)?text(option.name,120):null, optionPrice=record(option)?price(option.additional_price??0):null, optionAvailable=record(option)?boolInt(option.is_available):null; if(!optionName||optionPrice===null||optionAvailable===null) return fail(c,"Each option needs a name, a non-negative additional price, and a valid availability flag."); statements.push(c.env.DB.prepare("INSERT INTO modifier_options (id,group_id,name,additional_price,is_available,created_at,updated_at) VALUES (?,?,?,?,?,?,?)").bind(id(),groupId,optionName,optionPrice,optionAvailable,timestamp,timestamp)); }
    }
    await c.env.DB.batch(statements); return c.json({id:groupId,ok:true},201);
  } catch(error){ return dbError(c,error); }
});
api.put("/modifier-groups/:id", async (c) => {
  const body=await jsonBody(c); if(!body) return fail(c,"A JSON object is required."); const group=parseGroup(body); if(!group) return fail(c,"Provide a valid name, selection_type, and selection limits.");
  try {
    const statements=[c.env.DB.prepare("UPDATE modifier_groups SET name=?,selection_type=?,is_required=?,min_select=?,max_select=?,is_active=?,updated_at=? WHERE id=?").bind(group.name,group.selection_type,group.is_required,group.min_select,group.max_select,group.is_active,now(),c.req.param("id"))];
    if(body.options!==undefined) {
      if(!Array.isArray(body.options)) return fail(c,"Options must be an array."); const timestamp=now();
      for(const option of body.options) { const optionName=record(option)?text(option.name,120):null, optionPrice=record(option)?price(option.additional_price??0):null, optionAvailable=record(option)?boolInt(option.is_available):null; if(!optionName||optionPrice===null||optionAvailable===null) return fail(c,"Each option needs a name, a non-negative additional price, and a valid availability flag."); const optionId=record(option)?text(option.id,100)??id():id(); statements.push(c.env.DB.prepare("INSERT INTO modifier_options (id,group_id,name,additional_price,is_available,created_at,updated_at) VALUES (?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,additional_price=excluded.additional_price,is_available=excluded.is_available,updated_at=excluded.updated_at WHERE modifier_options.group_id=excluded.group_id").bind(optionId,c.req.param("id"),optionName,optionPrice,optionAvailable,timestamp,timestamp)); }
    }
    const results=await c.env.DB.batch(statements); return results[0].meta.changes?c.json({ok:true}):fail(c,"Modifier group not found.",404);
  } catch(error){ return dbError(c,error); }
});
api.delete("/modifier-groups/:id", async (c) => {
  const groupId=c.req.param("id"), used=await c.env.DB.prepare("SELECT 1 FROM product_modifier_groups WHERE modifier_group_id=? LIMIT 1").bind(groupId).first();
  const result=used?await c.env.DB.prepare("UPDATE modifier_groups SET is_active=0,updated_at=? WHERE id=?").bind(now(),groupId).run():await c.env.DB.prepare("DELETE FROM modifier_groups WHERE id=?").bind(groupId).run();
  return result.meta.changes?c.json({ok:true,archived:Boolean(used)}):fail(c,"Modifier group not found.",404);
});
api.post("/modifier-groups/:id/options", async (c) => {
  const body=await jsonBody(c); if(!body) return fail(c,"A JSON object is required."); const name=text(body.name,120), amount=price(body.additional_price??0), available=boolInt(body.is_available);
  if(!name||amount===null||available===null) return fail(c,"Option name and a non-negative additional price are required.");
  const optionId=id(), timestamp=now();
  try { await c.env.DB.prepare("INSERT INTO modifier_options (id,group_id,name,additional_price,is_available,created_at,updated_at) VALUES (?,?,?,?,?,?,?)").bind(optionId,c.req.param("id"),name,amount,available,timestamp,timestamp).run(); return c.json({id:optionId,ok:true},201); }
  catch(error){ return dbError(c,error); }
});
api.put("/modifier-options/:id", async (c) => {
  const body=await jsonBody(c); if(!body) return fail(c,"A JSON object is required."); const name=text(body.name,120), amount=price(body.additional_price), available=boolInt(body.is_available);
  if(!name||amount===null||available===null) return fail(c,"Option name and a non-negative additional price are required.");
  const result=await c.env.DB.prepare("UPDATE modifier_options SET name=?,additional_price=?,is_available=?,updated_at=? WHERE id=?").bind(name,amount,available,now(),c.req.param("id")).run(); return result.meta.changes?c.json({ok:true}):fail(c,"Modifier option not found.",404);
});
api.delete("/modifier-options/:id", async (c) => {
  const result=await c.env.DB.prepare("UPDATE modifier_options SET is_available=0,updated_at=? WHERE id=?").bind(now(),c.req.param("id")).run(); return result.meta.changes?c.json({ok:true,archived:true}):fail(c,"Modifier option not found.",404);
});
api.put("/products/:id/modifier-groups", async (c) => {
  const body=await jsonBody(c); if(!body) return fail(c,"A JSON object is required."); const assignments=parseAssignments(body.modifier_groups); if(!assignments) return fail(c,"modifier_groups must be an array of unique group IDs.");
  const productId=c.req.param("id"); const exists=await c.env.DB.prepare("SELECT 1 FROM products WHERE id=?").bind(productId).first(); if(!exists) return fail(c,"Product not found.",404);
  const statements=[c.env.DB.prepare("DELETE FROM product_modifier_groups WHERE product_id=?").bind(productId),...assignments.map((assignment)=>c.env.DB.prepare("INSERT INTO product_modifier_groups (id,product_id,modifier_group_id,display_order) VALUES (?,?,?,?)").bind(id(),productId,assignment.modifier_group_id,assignment.display_order))];
  try { await c.env.DB.batch(statements); return c.json({ok:true}); } catch(error){ return dbError(c,error); }
});

export default api;
