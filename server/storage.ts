import {
  eq,
  and,
  sql,
  gte,
  lte,
  desc,
  sum,
  isNull,
  isNotNull,
  ne,
  or,
  ilike,
  inArray,
} from "drizzle-orm";
import { db } from "./db";
import {
  users,
  colors,
  fabrics,
  dealers,
  cashboxes,
  systems,
  systemComponents,
  expenseTypes,
  components,
  multipliers,
  suppliers,
  orders,
  orderSashes,
  financeOperations,
  warehouseReceipts,
  warehouseReceiptItems,
  warehouseWriteoffs,
  auditLogs,
  notifications,
  cuttingLayouts,
  cuttingLayoutRows,
  measurements,
  measurementSashes,
  measurementPhotos,
  type User,
  type InsertUser,
  type Color,
  type InsertColor,
  type Fabric,
  type InsertFabric,
  type Dealer,
  type InsertDealer,
  CASH_ADJUSTMENT_TYPE,
  type Cashbox,
  type InsertCashbox,
  type System,
  type InsertSystem,
  type SystemComponent,
  type InsertSystemComponent,
  type ExpenseType,
  type InsertExpenseType,
  type Component,
  type InsertComponent,
  type Multiplier,
  type InsertMultiplier,
  type Supplier,
  type InsertSupplier,
  type Order,
  type InsertOrder,
  type OrderSash,
  type InsertOrderSash,
  type FinanceOperation,
  type InsertFinanceOperation,
  type WarehouseReceipt,
  type InsertWarehouseReceipt,
  type WarehouseReceiptItem,
  type InsertWarehouseReceiptItem,
  type WarehouseWriteoff,
  type InsertWarehouseWriteoff,
  type AuditLog,
  type InsertAuditLog,
  type Notification,
  type InsertNotification,
  type CuttingLayout,
  type InsertCuttingLayout,
  type CuttingLayoutRow,
  type InsertCuttingLayoutRow,
  type Measurement,
  type InsertMeasurement,
  type MeasurementSash,
  type InsertMeasurementSash,
  type MeasurementPhoto,
  type InsertMeasurementPhoto,
  installmentPlans,
  installmentPayments,
  type InstallmentPlan,
  type InsertInstallmentPlan,
  type InstallmentPayment,
  type InsertInstallmentPayment,
  dealerNotifications,
  type DealerNotification,
  type InsertDealerNotification,
  deviceTokens,
  type DeviceToken,
  type InsertDeviceToken,
  type DevicePlatform,
} from "@shared/schema";

// Pagination types
export interface PaginationParams {
  limit?: number;
  cursor?: string;
}

export interface PaginatedResult<T> {
  data: T[];
  nextCursor: string | null;
  hasMore: boolean;
}

export interface OrderFilters {
  /** Помеченные на удаление: не показывать (по умолчанию), вместе с остальными или только их. */
  deleted?: "exclude" | "include" | "only";
  status?: string;
  dealerId?: string;
  from?: string;
  to?: string;
  search?: string;
}

export interface FinanceOperationFilters {
  from?: string;
  to?: string;
  cashboxId?: string;
  type?: string;
  search?: string;
  draftsOnly?: boolean;
  /** Корректировки остатков касс — не приход и не расход: только в общем журнале. */
  withAdjustments?: boolean;
}

export interface WarehouseFilters {
  deleted?: "exclude" | "include" | "only";
  supplierId?: string;
  from?: string;
  to?: string;
  search?: string;
}

export interface AuditLogFilters {
  entityType?: string;
  action?: string;
  from?: string;
  to?: string;
}

// Деловая дата «сегодня» (YYYY-MM-DD) по Москве — как остальное приложение
// (client/src/lib/date.ts). Иначе отгрузка в 00:00–03:00 попала бы во вчерашний день.
function todayDateKey(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Moscow",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

export interface IStorage {
  // Users
  getUser(id: string): Promise<User | undefined>;
  getUserByEmail(email: string): Promise<User | undefined>;
  createUser(user: InsertUser): Promise<User>;
  updateUser(id: string, data: Partial<User>): Promise<User | undefined>;

  // Colors
  getColors(userId: string): Promise<Color[]>;
  createColor(color: InsertColor): Promise<Color>;
  updateColor(
    id: string,
    color: Partial<InsertColor>
  ): Promise<Color | undefined>;
  deleteColor(id: string): Promise<void>;

  // Fabrics
  getFabrics(userId: string): Promise<Fabric[]>;
  createFabric(fabric: InsertFabric): Promise<Fabric>;
  updateFabric(
    id: string,
    fabric: Partial<InsertFabric>
  ): Promise<Fabric | undefined>;
  deleteFabric(id: string): Promise<void>;

  // Dealers
  getDealers(userId: string): Promise<(Dealer & { balance: number })[]>;
  getDealer(id: string): Promise<Dealer | undefined>;
  createDealer(dealer: InsertDealer): Promise<Dealer>;
  updateDealer(
    id: string,
    dealer: Partial<InsertDealer>
  ): Promise<Dealer | undefined>;
  deleteDealer(id: string): Promise<void>;
  updateBulkDealerRates(
    userId: string,
    workshopRateRulon: string,
    workshopRateZebra: string
  ): Promise<number>;

  // Cashboxes
  getCashboxes(userId: string): Promise<(Cashbox & { balance: number })[]>;
  createCashbox(cashbox: InsertCashbox): Promise<Cashbox>;
  updateCashbox(
    id: string,
    cashbox: Partial<InsertCashbox>
  ): Promise<Cashbox | undefined>;
  deleteCashbox(id: string): Promise<void>;

  // Systems
  getSystems(userId: string): Promise<System[]>;
  createSystem(system: InsertSystem): Promise<System>;
  updateSystem(
    id: string,
    system: Partial<InsertSystem>
  ): Promise<System | undefined>;
  deleteSystem(id: string): Promise<void>;

  // System Components
  getSystemComponents(systemId: string): Promise<SystemComponent[]>;
  createSystemComponent(
    systemComponent: InsertSystemComponent
  ): Promise<SystemComponent>;
  deleteSystemComponentsBySystemId(systemId: string): Promise<void>;

  // Expense Types
  getExpenseTypes(userId: string): Promise<ExpenseType[]>;
  createExpenseType(expenseType: InsertExpenseType): Promise<ExpenseType>;
  updateExpenseType(
    id: string,
    expenseType: Partial<InsertExpenseType>
  ): Promise<ExpenseType | undefined>;
  deleteExpenseType(id: string): Promise<void>;

  // Components
  getComponents(userId: string): Promise<Component[]>;
  createComponent(component: InsertComponent): Promise<Component>;
  updateComponent(
    id: string,
    component: Partial<InsertComponent>
  ): Promise<Component | undefined>;
  deleteComponent(id: string): Promise<void>;

  // Multipliers
  getMultipliers(userId: string): Promise<Multiplier[]>;
  createMultiplier(multiplier: InsertMultiplier): Promise<Multiplier>;
  updateMultiplier(
    id: string,
    multiplier: Partial<InsertMultiplier>
  ): Promise<Multiplier | undefined>;
  deleteMultiplier(id: string): Promise<void>;

  // Suppliers
  getSuppliers(userId: string): Promise<(Supplier & { balance: number })[]>;
  getSupplier(id: string): Promise<Supplier | undefined>;
  createSupplier(supplier: InsertSupplier): Promise<Supplier>;
  updateSupplier(
    id: string,
    supplier: Partial<InsertSupplier>
  ): Promise<Supplier | undefined>;
  deleteSupplier(id: string): Promise<void>;

  // Orders
  getOrders(userId: string, filters?: OrderFilters): Promise<Order[]>;
  getOrdersPaginated(
    userId: string,
    params: PaginationParams,
    filters?: OrderFilters
  ): Promise<PaginatedResult<Order>>;
  getOrder(id: string): Promise<Order | undefined>;
  getNextOrderNumber(userId: string): Promise<number>;
  createOrder(order: InsertOrder): Promise<Order>;
  updateOrder(
    id: string,
    order: Partial<InsertOrder>
  ): Promise<Order | undefined>;
  unlinkMeasurementsFromOrder(orderId: string): Promise<void>;
  deleteOrder(id: string): Promise<void>;

  // Order Sashes
  getOrderSashes(orderId: string): Promise<OrderSash[]>;
  createOrderSash(sash: InsertOrderSash): Promise<OrderSash>;
  updateOrderSash(
    id: string,
    sash: Partial<InsertOrderSash>
  ): Promise<OrderSash | undefined>;
  deleteOrderSash(id: string): Promise<void>;
  deleteOrderSashesByOrderId(orderId: string): Promise<void>;

  // Finance Operations
  getFinanceOperations(
    userId: string,
    includeDrafts?: boolean,
    filters?: FinanceOperationFilters
  ): Promise<FinanceOperation[]>;
  getFinanceOperationsPaginated(
    userId: string,
    includeDrafts: boolean,
    params: PaginationParams,
    filters?: FinanceOperationFilters
  ): Promise<PaginatedResult<FinanceOperation>>;
  getFinanceOperation(id: string): Promise<FinanceOperation | undefined>;
  createFinanceOperation(
    operation: InsertFinanceOperation
  ): Promise<FinanceOperation>;
  updateFinanceOperation(
    id: string,
    operation: Partial<InsertFinanceOperation>
  ): Promise<FinanceOperation | undefined>;
  softDeleteFinanceOperation(id: string): Promise<FinanceOperation | undefined>;
  restoreFinanceOperation(id: string): Promise<FinanceOperation | undefined>;
  hardDeleteFinanceOperation(id: string): Promise<void>;

  // Warehouse
  getWarehouseReceipts(userId: string): Promise<WarehouseReceipt[]>;
  getWarehouseReceiptsPaginated(
    userId: string,
    params: PaginationParams,
    filters?: WarehouseFilters
  ): Promise<PaginatedResult<WarehouseReceipt>>;
  getWarehouseReceipt(id: string): Promise<WarehouseReceipt | undefined>;
  createWarehouseReceipt(
    receipt: InsertWarehouseReceipt
  ): Promise<WarehouseReceipt>;
  updateWarehouseReceipt(
    id: string,
    receipt: Partial<InsertWarehouseReceipt>
  ): Promise<WarehouseReceipt | undefined>;
  deleteWarehouseReceipt(id: string): Promise<void>;

  // Warehouse Receipt Items
  getWarehouseReceiptItems(receiptId: string): Promise<WarehouseReceiptItem[]>;
  createWarehouseReceiptItem(
    item: InsertWarehouseReceiptItem
  ): Promise<WarehouseReceiptItem>;
  deleteWarehouseReceiptItemsByReceiptId(receiptId: string): Promise<void>;
  getPreviousPrice(itemType: string, itemId: string): Promise<string | null>;

  // Warehouse Writeoffs
  getWarehouseWriteoffs(userId: string): Promise<WarehouseWriteoff[]>;
  getWarehouseWriteoffsByOrderId(orderId: string): Promise<WarehouseWriteoff[]>;
  createWarehouseWriteoff(
    writeoff: InsertWarehouseWriteoff
  ): Promise<WarehouseWriteoff>;
  deleteWarehouseWriteoffsByOrderId(orderId: string): Promise<void>;

  // Audit Logs
  createAuditLog(data: InsertAuditLog): Promise<AuditLog>;
  getAuditLogsPaginated(
    userId: string,
    params: PaginationParams,
    filters?: AuditLogFilters
  ): Promise<PaginatedResult<AuditLog>>;
  enrichAuditLogsWithEntityNames(
    logs: AuditLog[]
  ): Promise<(AuditLog & { entityDisplayName: string; resolvedIds: Record<string, string> })[]>;

  // Notifications
  createNotification(data: InsertNotification): Promise<Notification>;
  getNotifications(userId: string, limit?: number): Promise<Notification[]>;
  getUnreadNotificationCount(userId: string): Promise<number>;
  markNotificationRead(id: string): Promise<Notification | undefined>;
  markAllNotificationsRead(userId: string): Promise<void>;

  // Measurements
  getMeasurements(dealerId: string): Promise<Measurement[]>;
  getMeasurement(id: string): Promise<Measurement | undefined>;
  createMeasurement(measurement: InsertMeasurement): Promise<Measurement>;
  updateMeasurement(
    id: string,
    measurement: Partial<InsertMeasurement>
  ): Promise<Measurement | undefined>;
  deleteMeasurement(id: string): Promise<void>;

  // Measurement Sashes
  getMeasurementSashes(measurementId: string): Promise<MeasurementSash[]>;
  createMeasurementSash(
    sash: InsertMeasurementSash
  ): Promise<MeasurementSash>;
  deleteMeasurementSashesByMeasurementId(
    measurementId: string
  ): Promise<void>;

  // Measurement Photos
  getMeasurementPhotos(measurementId: string): Promise<MeasurementPhoto[]>;
  createMeasurementPhoto(
    photo: InsertMeasurementPhoto
  ): Promise<MeasurementPhoto>;
  deleteMeasurementPhoto(id: string): Promise<void>;
}

export class DatabaseStorage implements IStorage {
  private buildWarehouseConditions(userId: string, filters?: WarehouseFilters) {
    const conditions = [eq(warehouseReceipts.userId, userId)];
    const deleted = filters?.deleted ?? "exclude";
    if (deleted === "exclude") conditions.push(isNull(warehouseReceipts.deletedAt));
    if (deleted === "only") conditions.push(isNotNull(warehouseReceipts.deletedAt));

    if (filters?.supplierId && filters.supplierId !== "all") {
      conditions.push(eq(warehouseReceipts.supplierId, filters.supplierId));
    }
    if (filters?.from) {
      conditions.push(gte(warehouseReceipts.date, filters.from));
    }
    if (filters?.to) {
      conditions.push(lte(warehouseReceipts.date, filters.to));
    }
    if (filters?.search) {
      conditions.push(ilike(warehouseReceipts.comment, `%${filters.search}%`));
    }

    return conditions;
  }

  // Users
  async getUser(id: string): Promise<User | undefined> {
    const [user] = await db.select().from(users).where(eq(users.id, id));
    return user || undefined;
  }

  async getUserByEmail(email: string): Promise<User | undefined> {
    const [user] = await db.select().from(users).where(eq(users.email, email));
    return user || undefined;
  }

  async createUser(insertUser: InsertUser): Promise<User> {
    const [user] = await db.insert(users).values(insertUser).returning();
    return user;
  }

  async updateUser(id: string, data: Partial<User>): Promise<User | undefined> {
    const [updated] = await db
      .update(users)
      .set(data)
      .where(eq(users.id, id))
      .returning();
    return updated;
  }

  // Colors
  async getColors(userId: string): Promise<Color[]> {
    return db.select().from(colors).where(eq(colors.userId, userId));
  }

  async createColor(color: InsertColor): Promise<Color> {
    const [created] = await db.insert(colors).values(color).returning();
    return created;
  }

  async updateColor(
    id: string,
    color: Partial<InsertColor>
  ): Promise<Color | undefined> {
    const [updated] = await db
      .update(colors)
      .set(color)
      .where(eq(colors.id, id))
      .returning();
    return updated;
  }

  // Удаление из справочника — только пометка (как в УЭС); окончательно — server/deletions.ts.
  async deleteColor(id: string): Promise<void> {
    await db.update(colors).set({ deletedAt: new Date() }).where(eq(colors.id, id));
  }

  // Fabrics
  async getFabrics(userId: string): Promise<Fabric[]> {
    return db.select().from(fabrics).where(eq(fabrics.userId, userId));
  }

  async createFabric(fabric: InsertFabric): Promise<Fabric> {
    const [created] = await db.insert(fabrics).values(fabric).returning();
    return created;
  }

  async updateFabric(
    id: string,
    fabric: Partial<InsertFabric>
  ): Promise<Fabric | undefined> {
    const [updated] = await db
      .update(fabrics)
      .set(fabric)
      .where(eq(fabrics.id, id))
      .returning();
    return updated;
  }

  // Удаление из справочника — только пометка (как в УЭС); окончательно — server/deletions.ts.
  async deleteFabric(id: string): Promise<void> {
    await db.update(fabrics).set({ deletedAt: new Date() }).where(eq(fabrics.id, id));
  }

  // Dealers with balance calculation
  async getDealers(userId: string): Promise<(Dealer & { balance: number })[]> {
    const dealerList = await db
      .select()
      .from(dealers)
      .where(eq(dealers.userId, userId));

    const result = await Promise.all(
      dealerList.map(async (dealer) => {
        // Opening balance + orders sale price - payments received from dealer
        const orderTotals = await db
          .select({ total: sum(orders.salePrice) })
          .from(orders)
          .where(
            and(eq(orders.dealerId, dealer.id), eq(orders.userId, userId), isNull(orders.deletedAt))
          );

        const payments = await db
          .select({ total: sum(financeOperations.amount) })
          .from(financeOperations)
          .where(
            and(
              eq(financeOperations.dealerId, dealer.id),
              eq(financeOperations.type, "income"),
              eq(financeOperations.isDraft, false)
            )
          );

        const orderTotal = parseFloat(orderTotals[0]?.total?.toString() || "0");
        const paymentTotal = parseFloat(payments[0]?.total?.toString() || "0");
        const opening = parseFloat(dealer.openingBalance?.toString() || "0");

        // Balance = opening + orders - payments (negative means dealer owes us)
        const balance = opening + orderTotal - paymentTotal;

        return { ...dealer, balance: -balance }; // Negative because if they owe us, it's positive debt
      })
    );

    return result;
  }

  async getDealer(id: string): Promise<Dealer | undefined> {
    const [dealer] = await db.select().from(dealers).where(eq(dealers.id, id));
    return dealer;
  }

  async createDealer(dealer: InsertDealer): Promise<Dealer> {
    const [created] = await db.insert(dealers).values(dealer).returning();
    return created;
  }

  async updateDealer(
    id: string,
    dealer: Partial<InsertDealer>
  ): Promise<Dealer | undefined> {
    const [updated] = await db
      .update(dealers)
      .set(dealer)
      .where(eq(dealers.id, id))
      .returning();
    return updated;
  }

  // Удаление из справочника — только пометка (как в УЭС); окончательно — server/deletions.ts.
  async deleteDealer(id: string): Promise<void> {
    await db.update(dealers).set({ deletedAt: new Date() }).where(eq(dealers.id, id));
  }

  async updateBulkDealerRates(
    userId: string,
    workshopRateRulon: string,
    workshopRateZebra: string
  ): Promise<number> {
    const updated = await db
      .update(dealers)
      .set({ workshopRateRulon, workshopRateZebra })
      .where(eq(dealers.userId, userId))
      .returning();
    return updated.length;
  }

  // Cashboxes with balance calculation
  async getCashboxes(
    userId: string
  ): Promise<(Cashbox & { balance: number })[]> {
    const cashboxList = await db
      .select()
      .from(cashboxes)
      .where(eq(cashboxes.userId, userId));

    const result = await Promise.all(
      cashboxList.map(async (cashbox) => {
        const incomes = await db
          .select({ total: sum(financeOperations.amount) })
          .from(financeOperations)
          .where(
            and(
              eq(financeOperations.cashboxId, cashbox.id),
              eq(financeOperations.type, "income"),
              eq(financeOperations.isDraft, false)
            )
          );

        const expenses = await db
          .select({ total: sum(financeOperations.amount) })
          .from(financeOperations)
          .where(
            and(
              eq(financeOperations.cashboxId, cashbox.id),
              eq(financeOperations.type, "expense"),
              eq(financeOperations.isDraft, false)
            )
          );

        const supplierPayments = await db
          .select({ total: sum(financeOperations.amount) })
          .from(financeOperations)
          .where(
            and(
              eq(financeOperations.cashboxId, cashbox.id),
              eq(financeOperations.type, "supplier_payment"),
              eq(financeOperations.isDraft, false)
            )
          );

        const transfersOut = await db
          .select({ total: sum(financeOperations.amount) })
          .from(financeOperations)
          .where(
            and(
              eq(financeOperations.fromCashboxId, cashbox.id),
              eq(financeOperations.isDraft, false)
            )
          );

        const transfersIn = await db
          .select({ total: sum(financeOperations.amount) })
          .from(financeOperations)
          .where(
            and(
              eq(financeOperations.toCashboxId, cashbox.id),
              eq(financeOperations.isDraft, false)
            )
          );

        const opening = parseFloat(cashbox.openingBalance?.toString() || "0");
        const income = parseFloat(incomes[0]?.total?.toString() || "0");
        const expense = parseFloat(expenses[0]?.total?.toString() || "0");
        const supplier = parseFloat(
          supplierPayments[0]?.total?.toString() || "0"
        );
        const outTransfer = parseFloat(
          transfersOut[0]?.total?.toString() || "0"
        );
        const inTransfer = parseFloat(transfersIn[0]?.total?.toString() || "0");

        const balance =
          opening + income - expense - supplier - outTransfer + inTransfer;

        return { ...cashbox, balance };
      })
    );

    return result;
  }

  async createCashbox(cashbox: InsertCashbox): Promise<Cashbox> {
    const [created] = await db.insert(cashboxes).values(cashbox).returning();
    return created;
  }

  async updateCashbox(
    id: string,
    cashbox: Partial<InsertCashbox>
  ): Promise<Cashbox | undefined> {
    const [updated] = await db
      .update(cashboxes)
      .set(cashbox)
      .where(eq(cashboxes.id, id))
      .returning();
    return updated;
  }

  // Удаление из справочника — только пометка (как в УЭС); окончательно — server/deletions.ts.
  async deleteCashbox(id: string): Promise<void> {
    await db.update(cashboxes).set({ deletedAt: new Date() }).where(eq(cashboxes.id, id));
  }

  // Systems
  async getSystems(userId: string): Promise<System[]> {
    return db.select().from(systems).where(eq(systems.userId, userId));
  }

  async createSystem(system: InsertSystem): Promise<System> {
    const [created] = await db.insert(systems).values(system).returning();
    return created;
  }

  async updateSystem(
    id: string,
    system: Partial<InsertSystem>
  ): Promise<System | undefined> {
    const [updated] = await db
      .update(systems)
      .set(system)
      .where(eq(systems.id, id))
      .returning();
    return updated;
  }

  // Удаление из справочника — только пометка (как в УЭС); окончательно — server/deletions.ts.
  async deleteSystem(id: string): Promise<void> {
    await db.update(systems).set({ deletedAt: new Date() }).where(eq(systems.id, id));
  }

  // System Components
  async getSystemComponents(systemId: string): Promise<SystemComponent[]> {
    return db
      .select()
      .from(systemComponents)
      .where(eq(systemComponents.systemId, systemId));
  }

  async createSystemComponent(
    systemComponent: InsertSystemComponent
  ): Promise<SystemComponent> {
    const [created] = await db
      .insert(systemComponents)
      .values(systemComponent)
      .returning();
    return created;
  }

  async deleteSystemComponentsBySystemId(systemId: string): Promise<void> {
    await db
      .delete(systemComponents)
      .where(eq(systemComponents.systemId, systemId));
  }

  // Expense Types
  async getExpenseTypes(userId: string): Promise<ExpenseType[]> {
    return db
      .select()
      .from(expenseTypes)
      .where(eq(expenseTypes.userId, userId));
  }

  async createExpenseType(
    expenseType: InsertExpenseType
  ): Promise<ExpenseType> {
    const [created] = await db
      .insert(expenseTypes)
      .values(expenseType)
      .returning();
    return created;
  }

  async updateExpenseType(
    id: string,
    expenseType: Partial<InsertExpenseType>
  ): Promise<ExpenseType | undefined> {
    const [updated] = await db
      .update(expenseTypes)
      .set(expenseType)
      .where(eq(expenseTypes.id, id))
      .returning();
    return updated;
  }

  // Удаление из справочника — только пометка (как в УЭС); окончательно — server/deletions.ts.
  async deleteExpenseType(id: string): Promise<void> {
    await db.update(expenseTypes).set({ deletedAt: new Date() }).where(eq(expenseTypes.id, id));
  }

  // Components
  async getComponents(userId: string): Promise<Component[]> {
    return db.select().from(components).where(eq(components.userId, userId));
  }

  async createComponent(component: InsertComponent): Promise<Component> {
    const [created] = await db.insert(components).values(component).returning();
    return created;
  }

  async updateComponent(
    id: string,
    component: Partial<InsertComponent>
  ): Promise<Component | undefined> {
    const [updated] = await db
      .update(components)
      .set(component)
      .where(eq(components.id, id))
      .returning();
    return updated;
  }

  // Удаление из справочника — только пометка (как в УЭС); окончательно — server/deletions.ts.
  async deleteComponent(id: string): Promise<void> {
    await db.update(components).set({ deletedAt: new Date() }).where(eq(components.id, id));
  }

  // Multipliers
  async getMultipliers(userId: string): Promise<Multiplier[]> {
    return db.select().from(multipliers).where(eq(multipliers.userId, userId));
  }

  async createMultiplier(multiplier: InsertMultiplier): Promise<Multiplier> {
    const [created] = await db
      .insert(multipliers)
      .values(multiplier)
      .returning();
    return created;
  }

  async updateMultiplier(
    id: string,
    multiplier: Partial<InsertMultiplier>
  ): Promise<Multiplier | undefined> {
    const [updated] = await db
      .update(multipliers)
      .set(multiplier)
      .where(eq(multipliers.id, id))
      .returning();
    return updated;
  }

  // Удаление из справочника — только пометка (как в УЭС); окончательно — server/deletions.ts.
  async deleteMultiplier(id: string): Promise<void> {
    await db.update(multipliers).set({ deletedAt: new Date() }).where(eq(multipliers.id, id));
  }

  // Suppliers with balance calculation
  async getSuppliers(
    userId: string
  ): Promise<(Supplier & { balance: number })[]> {
    const supplierList = await db
      .select()
      .from(suppliers)
      .where(eq(suppliers.userId, userId));

    const result = await Promise.all(
      supplierList.map(async (supplier) => {
        const receipts = await db
          .select({ total: sum(warehouseReceipts.total) })
          .from(warehouseReceipts)
          .where(and(eq(warehouseReceipts.supplierId, supplier.id), isNull(warehouseReceipts.deletedAt)));

        const payments = await db
          .select({ total: sum(financeOperations.amount) })
          .from(financeOperations)
          .where(
            and(
              eq(financeOperations.supplierId, supplier.id),
              eq(financeOperations.type, "supplier_payment"),
              eq(financeOperations.isDraft, false)
            )
          );

        const opening = parseFloat(supplier.openingBalance?.toString() || "0");
        const receiptTotal = parseFloat(receipts[0]?.total?.toString() || "0");
        const paymentTotal = parseFloat(payments[0]?.total?.toString() || "0");

        // Balance = opening + receipts - payments (positive means we owe them)
        const balance = opening + receiptTotal - paymentTotal;

        return { ...supplier, balance };
      })
    );

    return result;
  }

  async getSupplier(id: string): Promise<Supplier | undefined> {
    const [supplier] = await db.select().from(suppliers).where(eq(suppliers.id, id));
    return supplier;
  }

  async createSupplier(supplier: InsertSupplier): Promise<Supplier> {
    const [created] = await db.insert(suppliers).values(supplier).returning();
    return created;
  }

  async updateSupplier(
    id: string,
    supplier: Partial<InsertSupplier>
  ): Promise<Supplier | undefined> {
    const [updated] = await db
      .update(suppliers)
      .set(supplier)
      .where(eq(suppliers.id, id))
      .returning();
    return updated;
  }

  // Удаление из справочника — только пометка (как в УЭС); окончательно — server/deletions.ts.
  async deleteSupplier(id: string): Promise<void> {
    await db.update(suppliers).set({ deletedAt: new Date() }).where(eq(suppliers.id, id));
  }

  // Orders
  private buildOrderConditions(userId: string, filters?: OrderFilters) {
    const conditions = [eq(orders.userId, userId)];
    const deleted = filters?.deleted ?? "exclude";
    if (deleted === "exclude") conditions.push(isNull(orders.deletedAt));
    if (deleted === "only") conditions.push(isNotNull(orders.deletedAt));

    if (filters?.status && filters.status !== "all") {
      conditions.push(eq(orders.status, filters.status));
    }
    if (filters?.dealerId && filters.dealerId !== "all") {
      conditions.push(eq(orders.dealerId, filters.dealerId));
    }
    if (filters?.from) {
      conditions.push(gte(orders.date, filters.from));
    }
    if (filters?.to) {
      conditions.push(lte(orders.date, filters.to));
    }
    if (filters?.search) {
      conditions.push(
        sql`(${orders.orderNumber}::text LIKE ${"%" + filters.search + "%"} OR ${orders.dealerId} IN (SELECT ${dealers.id} FROM ${dealers} WHERE LOWER(${dealers.fullName}) LIKE ${("%" + filters.search.toLowerCase() + "%")}))`
      );
    }

    return conditions;
  }

  async getOrders(userId: string, filters?: OrderFilters): Promise<Order[]> {
    const conditions = this.buildOrderConditions(userId, filters);
    const whereClause =
      conditions.length > 1 ? and(...conditions) : conditions[0];

    return db
      .select()
      .from(orders)
      .where(whereClause)
      .orderBy(desc(orders.orderNumber));
  }

  async getOrdersPaginated(
    userId: string,
    params: PaginationParams,
    filters?: OrderFilters
  ): Promise<PaginatedResult<Order>> {
    const limit = params.limit || 20;
    const cursor = params.cursor;

    const conditions = this.buildOrderConditions(userId, filters);
    const baseWhere = conditions.length > 1 ? and(...conditions) : conditions[0];
    let query = db.select().from(orders).where(baseWhere);

    if (cursor) {
      // Cursor is the orderNumber for stable pagination (newest first)
      const cursorOrderNumber = parseInt(cursor, 10);
      query = db
        .select()
        .from(orders)
        .where(
          and(
            baseWhere,
            sql`${orders.orderNumber} < ${cursorOrderNumber}`
          )
        );
    }

    const data = await query
      .orderBy(desc(orders.orderNumber))
      .limit(limit + 1);

    const hasMore = data.length > limit;
    const results = hasMore ? data.slice(0, limit) : data;

    const lastItem = results[results.length - 1];
    const nextCursor =
      hasMore && lastItem ? String(lastItem.orderNumber) : null;

    return { data: results, nextCursor, hasMore };
  }

  async getOrder(id: string): Promise<Order | undefined> {
    const [order] = await db.select().from(orders).where(eq(orders.id, id));
    return order || undefined;
  }

  async getNextOrderNumber(userId: string): Promise<number> {
    const result = await db
      .select({ maxNum: sql<number>`COALESCE(MAX(${orders.orderNumber}), 0)` })
      .from(orders)
      .where(eq(orders.userId, userId));
    return (result[0]?.maxNum || 0) + 1;
  }

  async createOrder(order: InsertOrder): Promise<Order> {
    const values: InsertOrder = { ...order };
    if (values.status === "Отгружен" && !values.shippedAt) {
      // Заказ заводят сразу отгруженным — это ввод прошедшей продажи, берём её дату.
      values.shippedAt = values.date || todayDateKey();
    }
    const [created] = await db.insert(orders).values(values).returning();
    return created;
  }

  async updateOrder(
    id: string,
    order: Partial<InsertOrder>
  ): Promise<Order | undefined> {
    const patch: Partial<InsertOrder> = { ...order };
    // Дата отгрузки ведётся здесь, чтобы её ставили все пути смены статуса
    // (PATCH статуса, канбан, редактирование заказа).
    if (patch.status !== undefined && patch.shippedAt === undefined) {
      if (patch.status === "Отгружен") {
        const [current] = await db
          .select({ status: orders.status, shippedAt: orders.shippedAt })
          .from(orders)
          .where(eq(orders.id, id));
        if (current && !(current.status === "Отгружен" && current.shippedAt)) {
          patch.shippedAt = todayDateKey();
        }
      } else {
        patch.shippedAt = null;
      }
    }
    const [updated] = await db
      .update(orders)
      .set(patch)
      .where(eq(orders.id, id))
      .returning();
    return updated;
  }

  async unlinkMeasurementsFromOrder(orderId: string): Promise<void> {
    await db
      .update(measurements)
      .set({ orderId: null })
      .where(eq(measurements.orderId, orderId));
  }

  // Только пометка на удаление; окончательно — server/deletions.ts.
  async deleteOrder(id: string): Promise<void> {
    await db.update(orders).set({ deletedAt: new Date() }).where(eq(orders.id, id));
  }


  // Order Sashes
  async getOrderSashes(orderId: string): Promise<OrderSash[]> {
    return db
      .select()
      .from(orderSashes)
      .where(eq(orderSashes.orderId, orderId));
  }

  async createOrderSash(sash: InsertOrderSash): Promise<OrderSash> {
    const [created] = await db.insert(orderSashes).values(sash).returning();
    return created;
  }

  async updateOrderSash(
    id: string,
    sash: Partial<InsertOrderSash>
  ): Promise<OrderSash | undefined> {
    const [updated] = await db
      .update(orderSashes)
      .set(sash)
      .where(eq(orderSashes.id, id))
      .returning();
    return updated;
  }

  async deleteOrderSash(id: string): Promise<void> {
    await db.delete(orderSashes).where(eq(orderSashes.id, id));
  }

  async deleteOrderSashesByOrderId(orderId: string): Promise<void> {
    await db.delete(orderSashes).where(eq(orderSashes.orderId, orderId));
  }

  // Finance Operations
  async getFinanceOperations(
    userId: string,
    includeDrafts: boolean = false,
    filters?: FinanceOperationFilters
  ): Promise<FinanceOperation[]> {
    const conditions = [eq(financeOperations.userId, userId)];
    if (!filters?.withAdjustments) {
      conditions.push(sql`${financeOperations.operationType} is distinct from ${CASH_ADJUSTMENT_TYPE}`);
    }

    if (filters?.draftsOnly) {
      conditions.push(eq(financeOperations.isDraft, true));
    } else if (!includeDrafts) {
      conditions.push(eq(financeOperations.isDraft, false));
    }
    if (filters?.from) {
      conditions.push(gte(financeOperations.date, filters.from));
    }
    if (filters?.to) {
      conditions.push(lte(financeOperations.date, filters.to));
    }
    if (filters?.type) {
      // «expense,supplier_payment» — несколько типов сразу (журнал РКО).
      const types = filters.type.split(",").filter(Boolean);
      conditions.push(
        types.length > 1
          ? inArray(financeOperations.type, types)
          : eq(financeOperations.type, types[0])
      );
    }
    if (filters?.cashboxId && filters.cashboxId !== "all") {
      conditions.push(
        or(
          eq(financeOperations.cashboxId, filters.cashboxId),
          eq(financeOperations.fromCashboxId, filters.cashboxId),
          eq(financeOperations.toCashboxId, filters.cashboxId)
        )
      );
    }
    if (filters?.search) {
      conditions.push(
        ilike(financeOperations.comment, `%${filters.search}%`)
      );
    }

    const whereClause =
      conditions.length > 1 ? and(...conditions) : conditions[0];

    return db
      .select()
      .from(financeOperations)
      .where(whereClause)
      .orderBy(desc(financeOperations.date), desc(financeOperations.id));
  }

  async getFinanceOperationsPaginated(
    userId: string,
    includeDrafts: boolean,
    params: PaginationParams,
    filters?: FinanceOperationFilters
  ): Promise<PaginatedResult<FinanceOperation>> {
    const limit = params.limit || 20;
    const cursor = params.cursor;

    const conditions = [eq(financeOperations.userId, userId)];
    if (!filters?.withAdjustments) {
      conditions.push(sql`${financeOperations.operationType} is distinct from ${CASH_ADJUSTMENT_TYPE}`);
    }
    if (filters?.draftsOnly) {
      conditions.push(eq(financeOperations.isDraft, true));
    } else if (!includeDrafts) {
      conditions.push(eq(financeOperations.isDraft, false));
    }
    if (filters?.from) {
      conditions.push(gte(financeOperations.date, filters.from));
    }
    if (filters?.to) {
      conditions.push(lte(financeOperations.date, filters.to));
    }
    if (filters?.type) {
      // «expense,supplier_payment» — несколько типов сразу (журнал РКО).
      const types = filters.type.split(",").filter(Boolean);
      conditions.push(
        types.length > 1
          ? inArray(financeOperations.type, types)
          : eq(financeOperations.type, types[0])
      );
    }
    if (filters?.cashboxId && filters.cashboxId !== "all") {
      conditions.push(
        or(
          eq(financeOperations.cashboxId, filters.cashboxId),
          eq(financeOperations.fromCashboxId, filters.cashboxId),
          eq(financeOperations.toCashboxId, filters.cashboxId)
        )
      );
    }
    if (filters?.search) {
      conditions.push(
        ilike(financeOperations.comment, `%${filters.search}%`)
      );
    }

    const baseCondition =
      conditions.length > 1 ? and(...conditions) : conditions[0];

    let query;

    if (cursor) {
      const [cursorDate, cursorId] = cursor.split("_");
      query = db
        .select()
        .from(financeOperations)
        .where(
          and(
            baseCondition,
            or(
              sql`${financeOperations.date} < ${cursorDate}`,
              and(
                sql`${financeOperations.date} = ${cursorDate}`,
                sql`${financeOperations.id} < ${cursorId}`
              )
            )
          )
        );
    } else {
      query = db.select().from(financeOperations).where(baseCondition);
    }

    const data = await query
      .orderBy(desc(financeOperations.date), desc(financeOperations.id))
      .limit(limit + 1);

    const hasMore = data.length > limit;
    const results = hasMore ? data.slice(0, limit) : data;

    const lastItem = results[results.length - 1];
    const nextCursor =
      hasMore && lastItem ? `${lastItem.date}_${lastItem.id}` : null;

    return { data: results, nextCursor, hasMore };
  }

  async getFinanceOperation(id: string): Promise<FinanceOperation | undefined> {
    const [op] = await db
      .select()
      .from(financeOperations)
      .where(eq(financeOperations.id, id));
    return op || undefined;
  }

  async createFinanceOperation(
    operation: InsertFinanceOperation
  ): Promise<FinanceOperation> {
    const [created] = await db
      .insert(financeOperations)
      .values(operation)
      .returning();
    return created;
  }

  async updateFinanceOperation(
    id: string,
    operation: Partial<InsertFinanceOperation>
  ): Promise<FinanceOperation | undefined> {
    const [updated] = await db
      .update(financeOperations)
      .set(operation)
      .where(eq(financeOperations.id, id))
      .returning();
    return updated;
  }

  async softDeleteFinanceOperation(
    id: string
  ): Promise<FinanceOperation | undefined> {
    const [updated] = await db
      .update(financeOperations)
      .set({ isDraft: true, deletedAt: new Date() })
      .where(eq(financeOperations.id, id))
      .returning();
    return updated;
  }

  async restoreFinanceOperation(
    id: string
  ): Promise<FinanceOperation | undefined> {
    const [updated] = await db
      .update(financeOperations)
      .set({ isDraft: false, deletedAt: null })
      .where(eq(financeOperations.id, id))
      .returning();
    return updated;
  }

  async hardDeleteFinanceOperation(id: string): Promise<void> {
    await db.delete(financeOperations).where(eq(financeOperations.id, id));
  }

  // Warehouse
  async getWarehouseReceipts(
    userId: string,
    filters?: WarehouseFilters
  ): Promise<WarehouseReceipt[]> {
    const conditions = this.buildWarehouseConditions(userId, filters);
    const whereClause =
      conditions.length > 1 ? and(...conditions) : conditions[0];

    return db
      .select()
      .from(warehouseReceipts)
      .where(whereClause)
      .orderBy(desc(warehouseReceipts.date), desc(warehouseReceipts.createdAt));
  }

  async getWarehouseReceiptsPaginated(
    userId: string,
    params: PaginationParams,
    filters?: WarehouseFilters
  ): Promise<PaginatedResult<WarehouseReceipt>> {
    const limit = params.limit || 20;
    const cursor = params.cursor;

    const conditions = this.buildWarehouseConditions(userId, filters);
    const baseWhere =
      conditions.length > 1 ? and(...conditions) : conditions[0];

    let query;

    if (cursor) {
      const [cursorDate, cursorCreatedAt] = cursor.split("_");
      query = db
        .select()
        .from(warehouseReceipts)
        .where(
          and(
            baseWhere,
            or(
              sql`${warehouseReceipts.date} < ${cursorDate}`,
              and(
                sql`${warehouseReceipts.date} = ${cursorDate}`,
                sql`${warehouseReceipts.createdAt} < ${cursorCreatedAt}`
              )
            )
          )
        );
    } else {
      query = db.select().from(warehouseReceipts).where(baseWhere);
    }

    const data = await query
      .orderBy(desc(warehouseReceipts.date), desc(warehouseReceipts.createdAt))
      .limit(limit + 1);

    const hasMore = data.length > limit;
    const results = hasMore ? data.slice(0, limit) : data;

    const lastItem = results[results.length - 1];
    const nextCursor =
      hasMore && lastItem ? `${lastItem.date}_${lastItem.createdAt?.toISOString() ?? ''}` : null;

    return { data: results, nextCursor, hasMore };
  }

  async getWarehouseReceipt(id: string): Promise<WarehouseReceipt | undefined> {
    const [receipt] = await db
      .select()
      .from(warehouseReceipts)
      .where(eq(warehouseReceipts.id, id));
    return receipt || undefined;
  }

  async createWarehouseReceipt(
    receipt: InsertWarehouseReceipt
  ): Promise<WarehouseReceipt> {
    const [created] = await db
      .insert(warehouseReceipts)
      .values(receipt)
      .returning();
    return created;
  }

  async updateWarehouseReceipt(
    id: string,
    receipt: Partial<InsertWarehouseReceipt>
  ): Promise<WarehouseReceipt | undefined> {
    const [updated] = await db
      .update(warehouseReceipts)
      .set(receipt)
      .where(eq(warehouseReceipts.id, id))
      .returning();
    return updated;
  }

  // Только пометка на удаление; окончательно — server/deletions.ts.
  async deleteWarehouseReceipt(id: string): Promise<void> {
    await db.update(warehouseReceipts).set({ deletedAt: new Date() }).where(eq(warehouseReceipts.id, id));
  }


  // Warehouse Receipt Items
  async getWarehouseReceiptItems(
    receiptId: string
  ): Promise<WarehouseReceiptItem[]> {
    return db
      .select()
      .from(warehouseReceiptItems)
      .where(eq(warehouseReceiptItems.receiptId, receiptId));
  }

  async createWarehouseReceiptItem(
    item: InsertWarehouseReceiptItem
  ): Promise<WarehouseReceiptItem> {
    const [created] = await db
      .insert(warehouseReceiptItems)
      .values(item)
      .returning();
    return created;
  }

  async deleteWarehouseReceiptItemsByReceiptId(
    receiptId: string
  ): Promise<void> {
    await db
      .delete(warehouseReceiptItems)
      .where(eq(warehouseReceiptItems.receiptId, receiptId));
  }

  async getPreviousPrice(
    itemType: string,
    itemId: string
  ): Promise<string | null> {
    const condition =
      itemType === "component"
        ? eq(warehouseReceiptItems.componentId, itemId)
        : eq(warehouseReceiptItems.fabricId, itemId);

    const result = await db
      .select({ price: warehouseReceiptItems.price })
      .from(warehouseReceiptItems)
      .where(condition)
      .orderBy(desc(warehouseReceiptItems.id))
      .limit(1);

    return result[0]?.price?.toString() || null;
  }

  // Warehouse Writeoffs
  async getWarehouseWriteoffs(userId: string): Promise<WarehouseWriteoff[]> {
    // Списания заказов, помеченных на удаление, не действуют — материал как бы вернулся на склад.
    return db
      .select()
      .from(warehouseWriteoffs)
      .where(
        and(
          eq(warehouseWriteoffs.userId, userId),
          sql`(${warehouseWriteoffs.orderId} is null or not exists (select 1 from ${orders} o where o.id = ${warehouseWriteoffs.orderId} and o.deleted_at is not null))`
        )
      );
  }

  async getWarehouseWriteoffsByOrderId(
    orderId: string
  ): Promise<WarehouseWriteoff[]> {
    return db
      .select()
      .from(warehouseWriteoffs)
      .where(eq(warehouseWriteoffs.orderId, orderId));
  }

  async createWarehouseWriteoff(
    writeoff: InsertWarehouseWriteoff
  ): Promise<WarehouseWriteoff> {
    const [created] = await db
      .insert(warehouseWriteoffs)
      .values(writeoff)
      .returning();
    return created;
  }

  async deleteWarehouseWriteoffsByOrderId(orderId: string): Promise<void> {
    await db
      .delete(warehouseWriteoffs)
      .where(eq(warehouseWriteoffs.orderId, orderId));
  }

  // Audit Logs
  async createAuditLog(data: InsertAuditLog): Promise<AuditLog> {
    const [created] = await db.insert(auditLogs).values(data).returning();
    return created;
  }

  async getAuditLogsPaginated(
    userId: string,
    params: PaginationParams,
    filters?: AuditLogFilters
  ): Promise<PaginatedResult<AuditLog>> {
    const limit = params.limit || 20;
    const cursor = params.cursor;

    const conditions = [eq(auditLogs.userId, userId)];

    if (filters?.entityType && filters.entityType !== "all") {
      conditions.push(eq(auditLogs.entityType, filters.entityType));
    }
    if (filters?.action && filters.action !== "all") {
      conditions.push(eq(auditLogs.action, filters.action));
    }
    if (filters?.from) {
      conditions.push(gte(auditLogs.createdAt, new Date(filters.from)));
    }
    if (filters?.to) {
      const toDate = new Date(filters.to);
      toDate.setHours(23, 59, 59, 999);
      conditions.push(lte(auditLogs.createdAt, toDate));
    }

    const baseWhere =
      conditions.length > 1 ? and(...conditions) : conditions[0];

    let query;
    if (cursor) {
      query = db
        .select()
        .from(auditLogs)
        .where(
          and(baseWhere, sql`${auditLogs.id} < ${cursor}`)
        );
    } else {
      query = db.select().from(auditLogs).where(baseWhere);
    }

    const data = await query
      .orderBy(desc(auditLogs.createdAt), desc(auditLogs.id))
      .limit(limit + 1);

    const hasMore = data.length > limit;
    const results = hasMore ? data.slice(0, limit) : data;

    const lastItem = results[results.length - 1];
    const nextCursor = hasMore && lastItem ? lastItem.id : null;

    return { data: results, nextCursor, hasMore };
  }

  /**
   * Обогащает записи аудит-лога человеческими именами сущностей.
   * Пакетно резолвит имена из соответствующих таблиц по entityType + entityId.
   */
  async enrichAuditLogsWithEntityNames(
    logs: AuditLog[]
  ): Promise<(AuditLog & { entityDisplayName: string; resolvedIds: Record<string, string> })[]> {
    if (logs.length === 0) return [];

    // Группируем entityId по типу
    const idsByType = new Map<string, Set<string>>();
    for (const log of logs) {
      const set = idsByType.get(log.entityType) ?? new Set();
      set.add(log.entityId);
      idsByType.set(log.entityType, set);
    }

    // Batch-resolve имена из каждой таблицы
    const nameMap = new Map<string, string>(); // `${entityType}:${entityId}` → display name

    const resolve = async (
      entityType: string,
      table: any,
      idCol: any,
      nameExpr: (row: any) => string
    ) => {
      const ids = idsByType.get(entityType);
      if (!ids || ids.size === 0) return;
      const rows = await db
        .select()
        .from(table)
        .where(inArray(idCol, Array.from(ids)));
      for (const row of rows) {
        nameMap.set(`${entityType}:${row.id}`, nameExpr(row));
      }
    };

    await Promise.all([
      resolve("order", orders, orders.id, (r) => `Заказ #${r.orderNumber}`),
      resolve("dealer", dealers, dealers.id, (r) => r.fullName),
      resolve("supplier", suppliers, suppliers.id, (r) => r.name),
      resolve("fabric", fabrics, fabrics.id, (r) => r.name),
      resolve("system", systems, systems.id, (r) => r.name),
      resolve("component", components, components.id, (r) => r.name),
      resolve("cashbox", cashboxes, cashboxes.id, (r) => r.name),
      resolve("color", colors, colors.id, (r) => r.name),
      resolve("expense_type", expenseTypes, expenseTypes.id, (r) => r.name),
      resolve("multiplier", multipliers, multipliers.id, (r) => r.name),
    ]);

    // Резолвим ID-значения внутри changes JSON (dealerId → имя дилера, и т.д.)
    // Маппинг: суффикс поля → таблица + колонка имени
    const idFieldResolvers: Record<string, { table: any; idCol: any; nameExpr: (r: any) => string }> = {
      userId: { table: users, idCol: users.id, nameExpr: (r) => r.name || r.email },
      dealerId: { table: dealers, idCol: dealers.id, nameExpr: (r) => r.fullName },
      supplierId: { table: suppliers, idCol: suppliers.id, nameExpr: (r) => r.name },
      cashboxId: { table: cashboxes, idCol: cashboxes.id, nameExpr: (r) => r.name },
      fabricId: { table: fabrics, idCol: fabrics.id, nameExpr: (r) => r.name },
      systemId: { table: systems, idCol: systems.id, nameExpr: (r) => r.name },
    };

    // Собираем все UUID из changes по типу поля
    const changeIds = new Map<string, Set<string>>(); // fieldName → Set<uuid>
    for (const log of logs) {
      if (!log.changes) continue;
      try {
        const parsed: { before?: Record<string, unknown>; after?: Record<string, unknown> } = JSON.parse(log.changes);
        for (const obj of [parsed.before, parsed.after]) {
          if (!obj) continue;
          for (const [field, value] of Object.entries(obj)) {
            if (field in idFieldResolvers && typeof value === "string" && value.length > 0) {
              const set = changeIds.get(field) ?? new Set();
              set.add(value);
              changeIds.set(field, set);
            }
          }
        }
      } catch {}
    }

    // Batch-resolve ID-значения из changes
    const idValueMap = new Map<string, string>(); // uuid → display name
    await Promise.all(
      Array.from(changeIds.entries()).map(async ([field, ids]) => {
        const resolver = idFieldResolvers[field];
        if (!resolver || ids.size === 0) return;
        const rows = await db
          .select()
          .from(resolver.table)
          .where(inArray(resolver.idCol, Array.from(ids)));
        for (const row of rows) {
          idValueMap.set(row.id, resolver.nameExpr(row));
        }
      })
    );

    // Собираем результат
    return logs.map((log) => {
      const key = `${log.entityType}:${log.entityId}`;
      let displayName = nameMap.get(key);

      if (!displayName) {
        // Фолбэк: проверяем metadata (для заказов может быть orderNumber)
        if (log.metadata) {
          try {
            const meta = JSON.parse(log.metadata);
            if (meta.orderNumber) displayName = `Заказ #${meta.orderNumber}`;
          } catch {}
        }
      }

      if (!displayName) {
        // Финальный фолбэк: короткий ID
        displayName = `#${log.entityId.slice(0, 8)}`;
      }

      return {
        ...log,
        entityDisplayName: displayName,
        resolvedIds: Object.fromEntries(idValueMap),
      };
    });
  }

  // Notifications
  async createNotification(data: InsertNotification): Promise<Notification> {
    const [created] = await db
      .insert(notifications)
      .values(data)
      .returning();
    return created;
  }

  async getNotifications(
    userId: string,
    limit: number = 50
  ): Promise<Notification[]> {
    return db
      .select()
      .from(notifications)
      .where(eq(notifications.userId, userId))
      .orderBy(desc(notifications.createdAt))
      .limit(limit);
  }

  async getUnreadNotificationCount(userId: string): Promise<number> {
    const result = await db
      .select({ count: sql<number>`count(*)` })
      .from(notifications)
      .where(
        and(
          eq(notifications.userId, userId),
          eq(notifications.isRead, false)
        )
      );
    return Number(result[0]?.count || 0);
  }

  async markNotificationRead(
    id: string
  ): Promise<Notification | undefined> {
    const [updated] = await db
      .update(notifications)
      .set({ isRead: true })
      .where(eq(notifications.id, id))
      .returning();
    return updated;
  }

  async markAllNotificationsRead(userId: string): Promise<void> {
    await db
      .update(notifications)
      .set({ isRead: true })
      .where(
        and(
          eq(notifications.userId, userId),
          eq(notifications.isRead, false)
        )
      );
  }

  // Cutting layouts
  async getCuttingLayoutsByOrder(orderId: string): Promise<CuttingLayout[]> {
    return db
      .select()
      .from(cuttingLayouts)
      .where(eq(cuttingLayouts.orderId, orderId))
      .orderBy(desc(cuttingLayouts.createdAt));
  }

  async getCuttingLayout(id: string): Promise<CuttingLayout | undefined> {
    const [layout] = await db
      .select()
      .from(cuttingLayouts)
      .where(eq(cuttingLayouts.id, id));
    return layout;
  }

  async getCuttingLayoutRows(layoutId: string): Promise<CuttingLayoutRow[]> {
    return db
      .select()
      .from(cuttingLayoutRows)
      .where(eq(cuttingLayoutRows.layoutId, layoutId))
      .orderBy(cuttingLayoutRows.rowIndex);
  }

  async createCuttingLayout(layout: InsertCuttingLayout): Promise<CuttingLayout> {
    const [created] = await db.insert(cuttingLayouts).values(layout).returning();
    return created;
  }

  async createCuttingLayoutRows(rows: InsertCuttingLayoutRow[]): Promise<CuttingLayoutRow[]> {
    if (rows.length === 0) return [];
    return db.insert(cuttingLayoutRows).values(rows).returning();
  }

  async deleteCuttingLayout(id: string): Promise<void> {
    await db.delete(cuttingLayouts).where(eq(cuttingLayouts.id, id));
  }

  async deleteCuttingLayoutsByOrder(orderId: string): Promise<void> {
    await db.delete(cuttingLayouts).where(eq(cuttingLayouts.orderId, orderId));
  }

  // ===== MEASUREMENTS =====
  async getMeasurements(dealerId: string): Promise<Measurement[]> {
    return db
      .select()
      .from(measurements)
      .where(eq(measurements.dealerId, dealerId))
      .orderBy(desc(measurements.createdAt));
  }

  async getMeasurement(id: string): Promise<Measurement | undefined> {
    const [measurement] = await db
      .select()
      .from(measurements)
      .where(eq(measurements.id, id));
    return measurement || undefined;
  }

  async createMeasurement(
    measurement: InsertMeasurement
  ): Promise<Measurement> {
    const [created] = await db
      .insert(measurements)
      .values(measurement)
      .returning();
    return created;
  }

  async updateMeasurement(
    id: string,
    data: Partial<InsertMeasurement>
  ): Promise<Measurement | undefined> {
    const [updated] = await db
      .update(measurements)
      .set(data)
      .where(eq(measurements.id, id))
      .returning();
    return updated;
  }

  async deleteMeasurement(id: string): Promise<void> {
    await db.delete(measurements).where(eq(measurements.id, id));
  }

  // ===== MEASUREMENT SASHES =====
  async getMeasurementSashes(
    measurementId: string
  ): Promise<MeasurementSash[]> {
    return db
      .select()
      .from(measurementSashes)
      .where(eq(measurementSashes.measurementId, measurementId));
  }

  async createMeasurementSash(
    sash: InsertMeasurementSash
  ): Promise<MeasurementSash> {
    const [created] = await db
      .insert(measurementSashes)
      .values(sash)
      .returning();
    return created;
  }

  async deleteMeasurementSashesByMeasurementId(
    measurementId: string
  ): Promise<void> {
    await db
      .delete(measurementSashes)
      .where(eq(measurementSashes.measurementId, measurementId));
  }

  // ===== MEASUREMENT PHOTOS =====
  async getMeasurementPhotos(
    measurementId: string
  ): Promise<MeasurementPhoto[]> {
    return db
      .select()
      .from(measurementPhotos)
      .where(eq(measurementPhotos.measurementId, measurementId));
  }

  async createMeasurementPhoto(
    photo: InsertMeasurementPhoto
  ): Promise<MeasurementPhoto> {
    const [created] = await db
      .insert(measurementPhotos)
      .values(photo)
      .returning();
    return created;
  }

  async deleteMeasurementPhoto(id: string): Promise<void> {
    await db
      .delete(measurementPhotos)
      .where(eq(measurementPhotos.id, id));
  }

  // ─── Installment Plans ───

  async createInstallmentPlan(data: InsertInstallmentPlan): Promise<InstallmentPlan> {
    const [created] = await db.insert(installmentPlans).values(data).returning();
    return created;
  }

  async createInstallmentPayment(data: InsertInstallmentPayment): Promise<InstallmentPayment> {
    const [created] = await db.insert(installmentPayments).values(data).returning();
    return created;
  }

  async getInstallmentPlanByOrderId(orderId: string): Promise<(InstallmentPlan & { payments: InstallmentPayment[] }) | null> {
    const [plan] = await db
      .select()
      .from(installmentPlans)
      .where(and(eq(installmentPlans.orderId, orderId), eq(installmentPlans.isActive, true)));
    if (!plan) return null;
    const payments = await db
      .select()
      .from(installmentPayments)
      .where(eq(installmentPayments.planId, plan.id))
      .orderBy(installmentPayments.paymentNumber);
    return { ...plan, payments };
  }

  async getInstallmentPayment(id: string): Promise<InstallmentPayment | undefined> {
    const [payment] = await db
      .select()
      .from(installmentPayments)
      .where(eq(installmentPayments.id, id));
    return payment;
  }

  async markInstallmentPaymentPaid(paymentId: string, financeOpId: string, paidAt: string): Promise<void> {
    await db
      .update(installmentPayments)
      .set({ isPaid: true, paidAt, financeOperationId: financeOpId })
      .where(eq(installmentPayments.id, paymentId));
  }

  async markInstallmentPaymentUnpaid(paymentId: string): Promise<void> {
    await db
      .update(installmentPayments)
      .set({ isPaid: false, paidAt: null, financeOperationId: null })
      .where(eq(installmentPayments.id, paymentId));
  }

  async deactivateInstallmentPlan(planId: string): Promise<void> {
    await db
      .update(installmentPlans)
      .set({ isActive: false })
      .where(eq(installmentPlans.id, planId));
  }

  async getOverdueInstallmentPayments(userId: string): Promise<(InstallmentPayment & { plan: InstallmentPlan })[]> {
    const today = new Date().toISOString().split("T")[0];
    const rows = await db
      .select({ payment: installmentPayments, plan: installmentPlans })
      .from(installmentPayments)
      .innerJoin(installmentPlans, eq(installmentPayments.planId, installmentPlans.id))
      .where(
        and(
          eq(installmentPayments.userId, userId),
          eq(installmentPayments.isPaid, false),
          eq(installmentPlans.isActive, true),
          lte(installmentPayments.dueDate, today)
        )
      );
    return rows.map((r) => ({ ...r.payment, plan: r.plan }));
  }

  // ─── Dealer Mobile ───

  async getDealerByLogin(login: string): Promise<Dealer | undefined> {
    const [dealer] = await db
      .select()
      .from(dealers)
      .where(eq(dealers.login, login));
    return dealer;
  }

  async getDealerOrders(dealerId: string, filters?: { status?: string; from?: string; to?: string; search?: string }): Promise<Order[]> {
    const conditions = [eq(orders.dealerId, dealerId), isNull(orders.deletedAt)];
    if (filters?.status) conditions.push(eq(orders.status, filters.status));
    if (filters?.from) conditions.push(gte(orders.date, filters.from));
    if (filters?.to) conditions.push(lte(orders.date, filters.to));
    if (filters?.search) {
      conditions.push(
        sql`CAST(${orders.orderNumber} AS TEXT) LIKE ${'%' + filters.search + '%'}`
      );
    }
    return db
      .select()
      .from(orders)
      .where(and(...conditions))
      .orderBy(desc(orders.date));
  }

  async getDealerBalance(dealerId: string): Promise<{ balance: number; shippedBalance: number; openingBalance: number; totalOrders: number; totalShippedOrders: number; totalPayments: number }> {
    const [dealer] = await db.select().from(dealers).where(eq(dealers.id, dealerId));
    if (!dealer) return { balance: 0, shippedBalance: 0, openingBalance: 0, totalOrders: 0, totalShippedOrders: 0, totalPayments: 0 };

    const [orderTotals] = await db
      .select({ total: sum(orders.salePrice) })
      .from(orders)
      .where(and(eq(orders.dealerId, dealerId), isNull(orders.deletedAt)));

    const [shippedOrderTotals] = await db
      .select({ total: sum(orders.salePrice) })
      .from(orders)
      .where(
        and(
          eq(orders.dealerId, dealerId),
          eq(orders.status, "Отгружен"),
          isNull(orders.deletedAt)
        )
      );

    const [paymentTotals] = await db
      .select({ total: sum(financeOperations.amount) })
      .from(financeOperations)
      .where(
        and(
          eq(financeOperations.dealerId, dealerId),
          eq(financeOperations.type, "income"),
          eq(financeOperations.isDraft, false)
        )
      );

    const opening = parseFloat(dealer.openingBalance?.toString() || "0");
    const totalOrd = parseFloat(orderTotals?.total?.toString() || "0");
    const totalShipped = parseFloat(shippedOrderTotals?.total?.toString() || "0");
    const totalPay = parseFloat(paymentTotals?.total?.toString() || "0");
    const balance = opening + totalOrd - totalPay;
    const shippedBalance = opening + totalShipped - totalPay;

    return { balance, shippedBalance, openingBalance: opening, totalOrders: totalOrd, totalShippedOrders: totalShipped, totalPayments: totalPay };
  }

  async getDealerPayments(dealerId: string): Promise<FinanceOperation[]> {
    return db
      .select()
      .from(financeOperations)
      .where(
        and(
          eq(financeOperations.dealerId, dealerId),
          eq(financeOperations.type, "income"),
          eq(financeOperations.isDraft, false),
          isNull(financeOperations.deletedAt)
        )
      )
      .orderBy(desc(financeOperations.date));
  }

  async getDealerInstallmentPlans(dealerId: string): Promise<(InstallmentPlan & { payments: InstallmentPayment[]; order: Order })[]> {
    const dealerOrders = await db
      .select({ id: orders.id })
      .from(orders)
      .where(and(eq(orders.dealerId, dealerId), isNull(orders.deletedAt)));

    const orderIds = dealerOrders.map((o) => o.id);
    if (orderIds.length === 0) return [];

    const plans = await db
      .select()
      .from(installmentPlans)
      .where(and(eq(installmentPlans.isActive, true), sql`${installmentPlans.orderId} = ANY(${orderIds})`));

    const result = [];
    for (const plan of plans) {
      const payments = await db
        .select()
        .from(installmentPayments)
        .where(eq(installmentPayments.planId, plan.id))
        .orderBy(installmentPayments.paymentNumber);
      const [order] = await db.select().from(orders).where(eq(orders.id, plan.orderId));
      result.push({ ...plan, payments, order });
    }
    return result;
  }

  // ─── Dealer Notifications ───

  async createDealerNotification(data: InsertDealerNotification): Promise<DealerNotification> {
    const [created] = await db.insert(dealerNotifications).values(data).returning();
    return created;
  }

  async getDealerNotifications(dealerId: string, limit = 50): Promise<DealerNotification[]> {
    return db
      .select()
      .from(dealerNotifications)
      .where(eq(dealerNotifications.dealerId, dealerId))
      .orderBy(desc(dealerNotifications.createdAt))
      .limit(limit);
  }

  async getDealerUnreadCount(dealerId: string): Promise<number> {
    const [result] = await db
      .select({ count: sql<number>`count(*)` })
      .from(dealerNotifications)
      .where(
        and(
          eq(dealerNotifications.dealerId, dealerId),
          eq(dealerNotifications.isRead, false)
        )
      );
    return Number(result?.count || 0);
  }

  async markAllDealerNotificationsRead(dealerId: string): Promise<void> {
    await db
      .update(dealerNotifications)
      .set({ isRead: true })
      .where(
        and(
          eq(dealerNotifications.dealerId, dealerId),
          eq(dealerNotifications.isRead, false)
        )
      );
  }

  async markDealerNotificationRead(id: string): Promise<void> {
    await db.update(dealerNotifications).set({ isRead: true }).where(eq(dealerNotifications.id, id));
  }

  // ─── Device Tokens (push notifications) ───

  async upsertDeviceToken(data: {
    token: string;
    platform: DevicePlatform;
    dealerId?: string | null;
    userId?: string | null;
  }): Promise<DeviceToken> {
    const [row] = await db
      .insert(deviceTokens)
      .values({
        token: data.token,
        platform: data.platform,
        dealerId: data.dealerId ?? null,
        userId: data.userId ?? null,
        lastSeenAt: new Date(),
      })
      .onConflictDoUpdate({
        target: [deviceTokens.token, deviceTokens.platform],
        set: {
          dealerId: data.dealerId ?? null,
          userId: data.userId ?? null,
          lastSeenAt: new Date(),
        },
      })
      .returning();
    return row;
  }

  async deleteDeviceToken(token: string, platform: DevicePlatform): Promise<void> {
    await db
      .delete(deviceTokens)
      .where(and(eq(deviceTokens.token, token), eq(deviceTokens.platform, platform)));
  }

  async getDeviceTokensForDealer(dealerId: string): Promise<DeviceToken[]> {
    return db.select().from(deviceTokens).where(eq(deviceTokens.dealerId, dealerId));
  }

  async getDeviceTokensForUser(userId: string): Promise<DeviceToken[]> {
    return db.select().from(deviceTokens).where(eq(deviceTokens.userId, userId));
  }
}

export const storage = new DatabaseStorage();
