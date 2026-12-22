import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import API from "../api";
import { restaurantService } from "../services/restaurantService";
import { getRestaurantSocket, releaseRestaurantSocket } from "../utils/restaurantSocket";
import RestaurantContext from "./restaurantContext";

export const RestaurantProvider = ({ children }) => {
  const [tokenSnapshots, setTokenSnapshots] = useState({});
  const [tableError, setTableError] = useState("");
  const latestRead = useRef(0);
  const [tables, setTables] = useState([]);
  const [menuItems, setMenuItems] = useState([]);
  const [tableStatusByNo, setTableStatusByNo] = useState({});
  const [selectedTable, setSelectedTable] = useState(null);

  /* ================= LOAD TABLES ================= */
  const loadTables = useCallback(async () => {
    const readId = ++latestRead.current;
    try {
      const { data } = await API.get("/restaurant/payment-board", { params: { scope: "tables" } });
      if (latestRead.current !== readId) return;
      if (!data.slices?.tables?.ok || !data.slices?.activeTokens?.ok) {
        throw new Error("Table or active order data unavailable");
      }
      const rows = data.tables.map((table) => ({
        id: table.id,
        name: String(table.number),
        floorName: table.floor_name || table.floorName || "",
        sectionName: table.section_name || table.sectionName || "",
        seatCount: Number(table.seat_count || table.seatCount || 0) || 4,
        statusColor: table.status_color || table.statusColor || "",
      }));

      const snapshots = Object.create(null);
      // The board orders live tokens newest first.
      for (const token of data.activeTokens) {
        const key = String(token.tableNumber);
        if (snapshots[key]) continue;
        snapshots[key] = {
          tokenId: token.id,
          tokenCode: token.tokenCode,
          waiterId: token.waiterId,
          waiterName: token.waiterName,
          items: token.items || [],
        };
      }
      setTables(rows);
      setTokenSnapshots(snapshots);
      setTableStatusByNo(Object.fromEntries(rows.map(({ name }) =>
        [name, snapshots[name]?.items.length ? "Occupied" : "Available"]
      )));
      setTableError("");
    } catch (err) {
      if (latestRead.current !== readId) return;
      console.error("Error loading tables:", err);
      setTableError("Could not refresh tables and orders. Reload before taking an order.");
    }
  }, []);

  /* ================= LOAD MENU ================= */
  const loadMenu = useCallback(
    async (tableNo = selectedTable) => {
      if (!tableNo) {
        setMenuItems([]);
        return;
      }

      try {
        const backendRows = await restaurantService.getMenu(tableNo);
        setMenuItems(backendRows || []);
      } catch (err) {
        console.log("Error loading menu:", err);
        setMenuItems([]);
      }
    },
    [selectedTable]
  );

  useEffect(() => {
    loadTables();
  }, [loadTables]);

  useEffect(() => {
    if (!selectedTable) {
      setMenuItems([]);
      return;
    }
    loadMenu(selectedTable);
  }, [selectedTable, loadMenu]);

  useEffect(() => {
    const refresh = () => loadTables();
    window.addEventListener("tokenUpdated", refresh);
    return () => window.removeEventListener("tokenUpdated", refresh);
  }, [loadTables]);

  useEffect(() => {

    let unsubscribed = false;

    const setupSocket = async () => {
      const socket = await getRestaurantSocket();
      if (!socket || unsubscribed) return;

      const refresh = () => loadTables();
      socket.on("table-assignment-changed", refresh);
      socket.on("kitchen-order-created", refresh);
      socket.on("kitchen-order-updated", refresh);

      return () => {
        socket.off("table-assignment-changed", refresh);
        socket.off("kitchen-order-created", refresh);
        socket.off("kitchen-order-updated", refresh);
      };
    };

    const teardownPromise = setupSocket();

    return () => {
      unsubscribed = true;
      Promise.resolve(teardownPromise).then((teardown) => teardown && teardown());

      releaseRestaurantSocket();
    };
  }, [loadTables]);

  /* ================= ADD TABLE ================= */
  const addTable = async (tableInput) => {
    const payload =
      typeof tableInput === "object" && tableInput !== null
        ? tableInput
        : { number: tableInput };
    const normalized = String(payload.number || "").trim();
    if (!normalized) throw new Error("Table number is required");

    const existing = tables.find((t) => String(t.name) === normalized);
   if (existing) {
  throw new Error("Table already exists");
}

    const tempId = `tmp-${Date.now()}`;
    const optimistic = {
      id: tempId,
      name: normalized,
      floorName: payload.floorName || "",
      sectionName: payload.sectionName || "",
      seatCount: Number(payload.seatCount || 4),
      statusColor: payload.statusColor || "",
    };

    setTables((prev) => [...prev, optimistic]);
    setTableStatusByNo((prev) => ({
      ...prev,
      [normalized]: "Available",
    }));

    try {
      const data = await restaurantService.addTable({
        number: normalized,
        floorName: payload.floorName || "",
        sectionName: payload.sectionName || "",
        seatCount: Number(payload.seatCount || 4),
        statusColor: payload.statusColor || "",
      });

      const persisted = {
        id: data.id || tempId,
        name: normalized,
        floorName: payload.floorName || "",
        sectionName: payload.sectionName || "",
        seatCount: Number(payload.seatCount || 4),
        statusColor: payload.statusColor || "",
      };

      setTables((prev) =>
        prev.map((t) => (t.id === tempId ? persisted : t))
      );

      return persisted;
    } catch (err) {
  console.log("Error adding table:", err);

  // rollback optimistic update
  setTables((prev) => prev.filter((t) => t.id !== tempId));

  throw err; // frontend ko error dikhega
}
  }
  /* ================= ADD MENU ITEM ================= */
  const addMenuItem = async (name, price, category, tableNoParam) => {
    const resolvedTable = tableNoParam || selectedTable;
    const tableNumber = resolvedTable ? String(resolvedTable) : null;

    if (!tableNumber) {
      throw new Error("Select table first");
    }

    const res = await restaurantService.addMenuItem({
      name,
      price: Number(price),
      category: category || "Others",
      tableNumber,
    });

    await loadMenu(resolvedTable);

    setTableStatusByNo((prev) => ({
      ...prev,
      [tableNumber]: "Occupied",
    }));

    return res;
  };

  /* ================= ORDER ================= */
  const getOrderItemsForTable = useCallback(async (tableNo) => {
    const order = await restaurantService.getPendingOrder(tableNo);
    if (!order?.id) return [];

    const items = await restaurantService.getOrderItems(order.id);

    return items.map((i) => ({
      orderItemId: i.id,
      name: i.name,
      quantity: i.quantity,
      unitPrice: i.price,
      category: i.category,
    }));
  }, []);

  const createOrder = useCallback(
    async ({ waiterName, tableNo, items, prepTimeMinutes, entityType = "Table" }) => {
      let payload = items || [];

      if (payload.length === 0) {
        payload = await getOrderItemsForTable(tableNo);
        payload = payload.map((i) => ({
          name: i.name,
          quantity: i.quantity,
          price: i.unitPrice,
        }));
      }

      if (payload.length === 0) return;

      await restaurantService.createOrder(tableNo, payload);

      await restaurantService.createKitchenOrder({
        table: tableNo,
        waiter: waiterName || "Waiter",
        entityType,
        prepTimeMinutes,
        items: payload,
      });
      window.dispatchEvent(new Event("kitchenUpdated"));

      await loadTables();
    },
    [getOrderItemsForTable, loadTables]
  );

  const clearOrder = async (tableNo = selectedTable) => {
    setTableStatusByNo((prev) => ({
      ...prev,
      [tableNo]: "Available",
    }));
  };

  const generateBill = async (billData) => {
    const res = await API.post("/restaurant/bill", billData);
    await loadTables();
    window.dispatchEvent(new Event("tokenUpdated"));
    return res.data;
  };

  const getTableStatus = (tableNo) => {
    return tableStatusByNo[String(tableNo)] || "Available";
  };

  const orderItems = useMemo(() => [], []);

  return (
    <RestaurantContext.Provider
      value={{
        tables,
        tokenSnapshots,
        tableError,
        menuItems,
        addTable,
        addMenuItem,
        orderItems,
        setSelectedTable,
        selectedTable,
        clearOrder,
        generateBill,
        getTableStatus,
        getOrderItemsForTable,
        createOrder,
        loadMenu,
        loadTables,
      }}
    >
      {children}
    </RestaurantContext.Provider>
  );
};
