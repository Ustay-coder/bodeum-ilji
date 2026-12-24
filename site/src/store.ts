import { isDocument, isStatus, type Order, type OrderStatus } from "./order";

export interface OrderStore {
  insert(order: Order): Promise<void>;
  find(id: string): Promise<Order | null>;
  list(): Promise<Order[]>;
  /** 없는 신청이면 false */
  setStatus(id: string, status: OrderStatus, now: number): Promise<boolean>;
  purge(cutoffs: { unpaidBefore: number; allBefore: number }): Promise<void>;
}

/** 관리 화면 한 번에 보여 줄 최근 신청 수 */
const LIST_LIMIT = 300;

export class BadOrderRow extends Error {
  constructor(column: string) {
    super(`orders.${column} 값이 올바르지 않습니다`);
    this.name = "BadOrderRow";
  }
}

type Row = Record<string, unknown>;

export function rowToOrder(row: Row): Order {
  const text = (column: string) => {
    const value = row[column];
    if (typeof value !== "string") throw new BadOrderRow(column);
    return value;
  };
  const integer = (column: string) => {
    const value = row[column];
    if (typeof value !== "number") throw new BadOrderRow(column);
    return value;
  };
  const document = text("document");
  const status = text("status");
  if (!isDocument(document)) throw new BadOrderRow("document");
  if (!isStatus(status)) throw new BadOrderRow("status");
  return {
    id: text("id"),
    plan: text("plan"),
    amount: integer("amount"),
    name: text("name"),
    email: text("email"),
    school: text("school"),
    depositor: text("depositor"),
    document,
    status,
    createdAt: integer("created_at"),
    paidAt: row.paid_at === null ? null : integer("paid_at"),
  };
}

export function d1Store(db: D1Database): OrderStore {
  return {
    async insert(o) {
      await db
        .prepare(
          `INSERT INTO orders (id, plan, amount, name, email, school, depositor, document, status, created_at, paid_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(o.id, o.plan, o.amount, o.name, o.email, o.school, o.depositor, o.document, o.status, o.createdAt, o.paidAt)
        .run();
    },
    async find(id) {
      const row = await db.prepare("SELECT * FROM orders WHERE id = ?").bind(id).first<Row>();
      return row ? rowToOrder(row) : null;
    },
    async list() {
      const { results } = await db
        .prepare("SELECT * FROM orders ORDER BY status = 'waiting' DESC, created_at DESC LIMIT ?")
        .bind(LIST_LIMIT)
        .all<Row>();
      return results.map(rowToOrder);
    },
    async setStatus(id, status, now) {
      // 취소는 입금한 때를 남긴다. 환불한 거래 기록을 보관 기간 전에 지우지 않기 위해서다
      const { meta } = await db
        .prepare(
          `UPDATE orders SET status = ?1,
             paid_at = CASE ?1 WHEN 'paid' THEN COALESCE(paid_at, ?2) WHEN 'waiting' THEN NULL ELSE paid_at END
           WHERE id = ?3`,
        )
        .bind(status, now, id)
        .run();
      return meta.changes > 0;
    },
    async purge({ unpaidBefore, allBefore }) {
      await db
        .prepare("DELETE FROM orders WHERE (paid_at IS NULL AND created_at < ?) OR created_at < ?")
        .bind(unpaidBefore, allBefore)
        .run();
    },
  };
}
