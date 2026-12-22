const machinesModel = require("../models/AttendanceMachinesModel");
const { syncMachine } = require("../services/zkSyncService");
const { zk } = require("../services/zkProtocol");

const TIME_RE = /^\d{1,2}:\d{2}(:\d{2})?$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const WINDOW_RE = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/;

const toTimeHms = (value, fallback) => {
  const text = String(value ?? "").trim();
  return TIME_RE.test(text) ? (text.length >= 8 ? text : `${text}:00`) : fallback;
};

const pad2 = (value) => String(value).padStart(2, "0");

// Default pull window: the last 24 hours of device time.
const defaultWindow = () => {
  const now = new Date();
  const end = `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())} ${pad2(now.getHours())}:${pad2(now.getMinutes())}:${pad2(now.getSeconds())}`;
  const startMs = now.getTime() - 24 * 60 * 60 * 1000;
  const start = new Date(startMs);
  const startText = `${start.getFullYear()}-${pad2(start.getMonth() + 1)}-${pad2(start.getDate())} ${pad2(start.getHours())}:${pad2(start.getMinutes())}:${pad2(start.getSeconds())}`;
  return { from: startText, to: end };
};

/**
 * Machine rows are stored in UTC, but the shift split is set against the
 * device clock, which usually runs local time. Apply the server offset so the
 * admin UI edits the same instants the punches are measured against.
 */
const shiftTimesForUi = (machine) => {
  const offsetMinutes = new Date().getTimezoneOffset();
  const shift = (text, fallback) => {
    const hms = toTimeHms(text, fallback);
    const [h, m] = hms.split(":").map(Number);
    const shifted = ((h * 60 + m + offsetMinutes) % 1440 + 1440) % 1440;
    return `${pad2(Math.floor(shifted / 60))}:${pad2(shifted % 60)}:00`;
  };
  return {
    dayShiftStart: shift(machine.day_shift_start, "09:00:00"),
    dayShiftEnd: shift(machine.day_shift_end, "18:30:00"),
    nightShiftStart: shift(machine.night_shift_start, "18:30:00"),
    nightShiftEnd: shift(machine.night_shift_end, "09:00:00"),
  };
};

const parseWindow = (body) => {
  if (!body || body.from === undefined || body.to === undefined) return defaultWindow();
  if (!WINDOW_RE.test(String(body.from)) || !WINDOW_RE.test(String(body.to))) {
    const error = new Error("from/to must be 'YYYY-MM-DD HH:mm:ss'");
    error.statusCode = 400;
    throw error;
  }
  return { from: String(body.from), to: String(body.to) };
};

const validateMachineBody = (body) => {
  const host = String(body.ip ?? body.host ?? "").trim();
  if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(host) && host !== "localhost" && !/^\[?[0-9a-fA-F:]+\]?$/.test(host)) {
    const error = new Error("ip must be an IPv4 address");
    error.statusCode = 400;
    throw error;
  }
  const name = String(body.name ?? "").trim();
  if (name === "") {
    const error = new Error("name is required");
    error.statusCode = 400;
    throw error;
  }
  const port = Number(body.port ?? 4380);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    const error = new Error("port must be 1-65535");
    error.statusCode = 400;
    throw error;
  }
  const machineIp = String(body.machineIp ?? body.machine_ip ?? host).trim();
  const machinePort = Number(body.machinePort ?? body.machine_port ?? port);

  // Reject the publicly documented factory default. Admin must provide a
  // password; if they don't, generate a random 8-digit numeric one.
  const rawPassword = String(body.machinePassword ?? body.machine_password ?? "").trim();
  if (!rawPassword) {
    const error = new Error("machine password is required (provide a secure password for the device)");
    error.statusCode = 400;
    throw error;
  }
  if (rawPassword === "00000000") {
    const error = new Error("factory default password '00000000' is not allowed — use a secure password");
    error.statusCode = 400;
    throw error;
  }

  return {
    name,
    ip: host,
    port,
    machineIp,
    machinePort,
    machinePassword: rawPassword,
    status: body.status === "inactive" ? "inactive" : "active",
    dayShiftStart: toTimeHms(body.dayShiftStart ?? body.day_shift_start, "09:00:00"),
    dayShiftEnd: toTimeHms(body.dayShiftEnd ?? body.day_shift_end, "18:00:00"),
    nightShiftStart: toTimeHms(body.nightShiftStart ?? body.night_shift_start, "18:00:00"),
    nightShiftEnd: toTimeHms(body.nightShiftEnd ?? body.night_shift_end, "09:00:00"),
  };
};

const publicMachine = (row, lastPull) => {
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    ip: row.ip,
    port: row.port,
    machineIp: row.machine_ip,
    machinePort: row.machine_port,
    status: row.status,
    dayShiftStart: row.day_shift_start,
    dayShiftEnd: row.day_shift_end,
    nightShiftStart: row.night_shift_start,
    nightShiftEnd: row.night_shift_end,
    lastSyncAt: row.last_sync_at,
    lastSyncStatus: row.last_sync_status,
    lastPull,
  };
};

// POST /api/zk/machines
async function createMachine(req, res) {
  try {
    await machinesModel.ensureSchema();
    const machine = await machinesModel.createMachine(validateMachineBody(req.body));
    res.status(201).json({ message: "Machine registered", machine: publicMachine(machine) });
  } catch (error) {
    res.status(error.statusCode || 500).json({ message: error.message, error });
  }
}

// GET /api/zk/machines
async function listMachines(req, res) {
  try {
    await machinesModel.ensureSchema();
    const machines = await machinesModel.listMachines();
    const withPulls = await Promise.all(
      machines.map(async (m) => ({ row: m, lastPull: await machinesModel.lastPull(m.id) }))
    );
    res.json({ machines: withPulls.map(({ row, lastPull }) => publicMachine(row, lastPull)) });
  } catch (error) {
    res.status(500).json({ message: error.message, error });
  }
}

// PUT /api/zk/machines/:id
async function updateMachine(req, res) {
  try {
    await machinesModel.ensureSchema();
    const id = Number(req.params.id);
    const machine = await machinesModel.updateMachine(id, req.body || {});
    if (!machine) return res.status(404).json({ message: "Machine not found" });
    res.json({ message: "Machine updated", machine: publicMachine(machine) });
  } catch (error) {
    res.status(error.statusCode || 500).json({ message: error.message, error });
  }
}

// DELETE /api/zk/machines/:id
async function deleteMachine(req, res) {
  try {
    await machinesModel.ensureSchema();
    const id = Number(req.params.id);
    const deleted = await machinesModel.deleteMachine(id);
    if (!deleted) return res.status(404).json({ message: "Machine not found" });
    res.json({ message: "Machine removed", id });
  } catch (error) {
    res.status(error.statusCode || 500).json({ message: error.message, error });
  }
}

// POST /api/zk/machines/:id/set-time
// Aligns the device clock with the server when the drift exceeds 30 s —
// required on ESSL units, whose drifted clocks otherwise misfile punches.
async function setMachineTime(req, res) {
  let machine = null
  try {
    await machinesModel.ensureSchema()
    machine = await machinesModel.getMachine(Number(req.params.id))
    if (!machine) return res.status(404).json({ message: "Machine not found" })
    const result = await zk.setDeviceTime(machine, { toleranceSeconds: 30 })
    res.json({ machine: machine.name, ...result })
  } catch (error) {
    const target = `${machine?.machine_ip || machine?.ip}:${machine?.machine_port || machine?.port || 4380}`
    console.error(`[zk set-time] ${target}`, error)
    res.status(error.statusCode || 502).json({
      message: `Could not set time on ${target}: ${error.message || "device handshake failed"}`,
      code: error.code || error.err?.code || null,
    })
  }
}

// POST /api/zk/machines/:id/verify-time
async function verifyTime(req, res) {
  try {
    await machinesModel.ensureSchema();
    const machine = await machinesModel.getMachine(Number(req.params.id));
    if (!machine) return res.status(404).json({ message: "Machine not found" });
    const result = await zk.verifyTime(machine);
    res.json({ machine: machine.name, ...result });
  } catch (error) {
    res.status(error.statusCode || 500).json({ message: error.message, error });
  }
}

// POST /api/zk/machines/:id/test-connection
async function testConnection(req, res) {
  let machine = null;
  try {
    await machinesModel.ensureSchema();
    machine = await machinesModel.getMachine(Number(req.params.id));
    if (!machine) return res.status(404).json({ message: "Machine not found" });
    const result = await zk.testConnection(machine);
    res.json({ machine: machine.name, ...result });
  } catch (error) {
    const target = `${machine?.machine_ip || machine?.ip}:${machine?.machine_port || machine?.port || 4380}`;
    console.error(`[zk test-connection] ${target}`, error);
    res.status(error.statusCode || 502).json({
      message: `Could not connect to ${target}: ${error.message || "device handshake failed"}`,
      code: error.code || error.err?.code || null,
    });
  }
}

// POST /api/zk/machines/:id/device-users
// Reads the users (fingerprint enrolments) registered on the device and
// resolves each one against the badge map / employee_code / numeric id.
// Unmatched ids are the ones an operator should pin via the badge map.
async function deviceUsers(req, res) {
  let machine = null;
  try {
    await machinesModel.ensureSchema();
    machine = await machinesModel.getMachine(Number(req.params.id));
    if (!machine) return res.status(404).json({ message: "Machine not found" });

    const { resolveEmployeeId } = require("../services/zkSyncService");
    const db = require("../config/db");
    const rawUsers = await zk.getDeviceUsers(machine);

    const conn = await db.getConnection();
    try {
      const users = [];
      for (const user of rawUsers) {
        let employeeId = null;
        if (user.deviceId) employeeId = await resolveEmployeeId(conn, user.deviceId);
        let employee = null;
        if (employeeId) {
          const [rows] = await conn.query(
            "SELECT id, first_name, last_name, employee_code FROM employees WHERE id = ? LIMIT 1",
            [employeeId]
          );
          employee = rows[0] || null;
        }
        users.push({
          uid: user.uid,
          deviceName: user.name || null,
          deviceId: user.deviceId || String(user.uid),
          matched: Boolean(employeeId),
          employee,
        });
      }
      res.json({
        machine: machine.name,
        users,
        unmatched: users.filter((u) => !u.matched).map((u) => u.deviceId),
      });
    } finally {
      conn.release();
    }
  } catch (error) {
    const target = `${machine?.machine_ip || machine?.ip}:${machine?.machine_port || machine?.port || 4380}`;
    console.error(`[zk device-users] ${target}`, error);
    res.status(error.statusCode || 502).json({
      message: `Could not read users from ${target}: ${error.message || "device handshake failed"}`,
      code: error.code || error.err?.code || null,
    });
  }
}

// POST /api/zk/machines/:id/sync
async function sync(req, res) {
  try {
    await machinesModel.ensureSchema();
    const machine = await machinesModel.getMachine(Number(req.params.id));
    if (!machine) return res.status(404).json({ message: "Machine not found" });

    const body = req.body || {};
    const window = parseWindow(body);
    if (body.deleteAfter === true) return res.status(400).json({message:"Clearing device logs is disabled. Sync without deletion."});
    const deleteAfter = false;
    const summary = await syncMachine(machine, {
      from: window.from,
      to: window.to,
      deleteAfter,
      actor: req.user ? req.user.email || req.user.username || req.user.id : null,
    });
    res.json({ message: "ZK sync complete", ...summary });
  } catch (error) {
    res.status(error.statusCode || 500).json({ message: error.message, error });
  }
}

// GET /api/zk/machines/:id/pulls
async function pulls(req, res) {
  try {
    await machinesModel.ensureSchema();
    const machine = await machinesModel.getMachine(Number(req.params.id));
    if (!machine) return res.status(404).json({ message: "Machine not found" });
    const rows = await machinesModel.pullsForMachine(machine.id, Number(req.query.limit) || 20);
    res.json({ pulls: rows });
  } catch (error) {
    res.status(500).json({ message: error.message, error });
  }
}

// --- Badge map: map the device fingerprint id an employee is enrolled under
// --- to their employees.id row, so their punches resolve on the next sync.
async function badgeMap(req, res) {
  try {
    await machinesModel.ensureSchema();
    const rows = await machinesModel.listBadgeMappings();
    res.json({ mappings: rows });
  } catch (error) {
    res.status(500).json({ message: error.message, error });
  }
}

async function badgeMapSet(req, res) {
  try {
    await machinesModel.ensureSchema();
    const { deviceUserId, employeeId } = req.body || {};
    const device = String(deviceUserId ?? "").trim();
    const empId = Number(employeeId);
    if (!device) return res.status(400).json({ message: "deviceUserId required" });
    if (!Number.isFinite(empId) || empId <= 0) return res.status(400).json({ message: "employeeId required" });
    const db = require("../config/db");
    const [[emp]] = await db.query("SELECT id FROM employees WHERE id = ? LIMIT 1", [empId]);
    if (!emp) return res.status(404).json({ message: "Employee not found" });
    await machinesModel.mapBadge(device, empId);
    res.json({ mapped: { deviceUserId: device, employeeId: empId } });
  } catch (error) {
    res.status(500).json({ message: error.message, error });
  }
}

async function badgeMapDelete(req, res) {
  try {
    await machinesModel.ensureSchema();
    const device = String(req.params.deviceUserId ?? "").trim();
    if (!device) return res.status(400).json({ message: "deviceUserId required" });
    await machinesModel.unmapBadge(device);
    res.json({ unmapped: device });
  } catch (error) {
    res.status(500).json({ message: error.message, error });
  }
}

module.exports = {
  createMachine,
  listMachines,
  updateMachine,
  deleteMachine,
  testConnection,
  verifyTime,
  setMachineTime,
  deviceUsers,
  sync,
  pulls,
  badgeMap,
  badgeMapSet,
  badgeMapDelete,
};
