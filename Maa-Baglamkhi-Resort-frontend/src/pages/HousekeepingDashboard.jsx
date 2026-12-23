import RoleDashboardShell from "../components/roleDashboards/RoleDashboardShell";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  FaBroom,
  FaCheckCircle,
  FaClipboardList,
  FaTasks,
  FaUserClock,
} from "react-icons/fa";

import useDashboardAutoRefresh from "../hooks/useDashboardAutoRefresh";
import { housekeepingService } from "../services/housekeepingService";
import API from "../api";

const floorFromRoom = (roomNo) => {
  const match = /^(\d)/.exec(String(roomNo || ""));
  return match ? `Floor ${match[1]}` : "Ground / Other";
};

const normalizeNotification = (row) => ({
  id: row.id,
  roomId: row.roomId || row.room_id,
  roomNo: row.roomNo || row.room_no || row.room,
  assignedTo: row.assignedTo || row.assigned_to || "No Housekeeper",
  assignedBy: row.receptionist || "Front Desk",
  task: row.message || row.taskLabel || row.task_label || "Room Cleaning",
  taskLabel: row.taskLabel || row.task_label || "Room Cleaning",
  sentAt: row.sentAt || row.sent_at,
  dueAt: row.dueAt || row.due_at,
  completedAt: row.completedAt || row.completed_at,
  status: row.status || "New",
});

const normalizeStatus = (raw) =>
  String(raw || "").trim().replaceAll("_", " ");

const TASK_TYPE_LABEL = {
  cleaning: "Cleaning",
  deep_clean: "Deep Clean",
  inspection: "Inspection",
  setup: "Setup",
  maintenance: "Maintenance",
  other: "Other",
};

const roomTypeLabel = (value) =>
  TASK_TYPE_LABEL[String(value || "").toLowerCase()] ||
  String(value || "").trim().replaceAll("_", " ") ||
  "Room Cleaning";

const fallback = "--";

import { isClean, isReadyForBooking } from "../utils/roomStatus";
const statusPill = (status) => {
  const s = normalizeStatus(status).toLowerCase();
  if (isClean(s)) return { label: status, cls: "bg-emerald-50 text-emerald-700 border border-emerald-200" };
  if (s.includes("dirty")) return { label: status, cls: "bg-amber-50 text-amber-700 border border-amber-200" };
  if (s.includes("progress") || s.includes("cleaning")) return { label: status, cls: "bg-violet-50 text-violet-700 border border-violet-200" };
  if (s.includes("occupied")) return { label: status, cls: "bg-rose-50 text-rose-700 border border-rose-200" };
  if (s.includes("block") || s.includes("service")) return { label: status, cls: "bg-slate-50 text-slate-600 border border-slate-200" };
  return { label: status || "Unknown", cls: "bg-slate-50 text-slate-600 border border-slate-200" };
};

const durationFromTimestamps = (sentAt, dueAt) => {
  const start = sentAt ? new Date(sentAt) : null;
  const end = dueAt ? new Date(dueAt) : null;
  if (!start || !end || Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return "--";
  const diffMs = end.getTime() - start.getTime();
  const mins = Math.round(diffMs / 60000);
  if (mins <= 0) return "< 1 min";
  return `${mins} min`;
};

const timeLeftLabel = (dueAt) => {
  if (!dueAt) return null;
  const due = new Date(dueAt);
  if (Number.isNaN(due.getTime())) return null;
  const diffMs = due.getTime() - Date.now();
  if (diffMs < 0) return { text: "Overdue", cls: "text-rose-600 font-semibold" };
  const mins = Math.round(diffMs / 60000);
  if (mins < 60) return { text: `${mins} min left`, cls: "text-amber-600 font-semibold" };
  const hrs = Math.round(mins / 60);
  return { text: `${hrs} hr left`, cls: "text-slate-600" };
};

const HousekeepingDashboard = () => {
  const [loadError, setLoadError] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [rooms, setRooms] = useState([]);
  const [notifications, setNotifications] = useState([]);
  const [assignments, setAssignments] = useState([]);

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    setError("");

    try {
      const [roomsResponse, notificationsResponse, assignmentsResponse] =
        await Promise.allSettled([
          housekeepingService.getAllRooms(),
          API.get("/housekeeping/notifications"),
          API.get("/assignments"),
        ]);

      const roomsData =
        roomsResponse.status === "fulfilled" && Array.isArray(roomsResponse.value)
          ? roomsResponse.value
          : [];
      const notificationsData =
        notificationsResponse.status === "fulfilled" &&
        Array.isArray(notificationsResponse.value?.data)
          ? notificationsResponse.value.data
          : [];
      const assignmentsData =
        assignmentsResponse.status === "fulfilled" &&
        Array.isArray(assignmentsResponse.value?.data)
          ? assignmentsResponse.value.data
          : [];

      setLoadError([roomsResponse,notificationsResponse,assignmentsResponse].some(r=>r.status==="rejected") ? "Some housekeeping data could not be refreshed." : "");
      if (roomsResponse.status === "fulfilled") setRooms(roomsData);
      if (notificationsResponse.status === "fulfilled") setNotifications(notificationsData.map(normalizeNotification));
      if (assignmentsResponse.status === "fulfilled") setAssignments(assignmentsData);
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  useDashboardAutoRefresh(load);

  const dirtyCount = useMemo(() => rooms.filter((room) => String(room.status || "").toLowerCase().includes("dirty")).length, [rooms]);
  const cleanCount = useMemo(() => rooms.filter(isReadyForBooking).length, [rooms]);
  const inProgressCount = useMemo(() => rooms.filter(room => /progress|cleaning/i.test(room.status)).length, [rooms]);
  const assignedCount = useMemo(() => rooms.filter((room) => {
    const a = String(room.assignee || "");
    return a && a.toLowerCase() !== "no housekeeper";
  }).length, [rooms]);

  const floorMap = useMemo(() => {
    const map = new Map();
    rooms.forEach((room) => {
      const floor = floorFromRoom(room.roomNo || room.roomNumber);
      map.set(floor, (map.get(floor) || 0) + 1);
    });
    return map;
  }, [rooms]);

  // Build one entry per room: the most recent active notification per room
  // is joined in so we get assignee, duration, assigned-by, and time left.
  const assignmentEntries = useMemo(() => {
    const notifMap = new Map();
    notifications.forEach((n) => {
      const key = String(n.roomNo || n.roomId || "").trim();
      if (!key) return;
      const existing = notifMap.get(key);
      if (!existing || (n.sentAt && (!existing.sentAt || new Date(n.sentAt) > new Date(existing.sentAt)))) {
        notifMap.set(key, n);
      }
    });

    // The real assignments table is the source of truth for a room's task,
    // assignee and priority. hk_messages lags behind it, so prefer it.
    const assignmentMap = new Map();
    assignments.forEach((a) => {
      const key = String(a.room_number || a.room_number || "").trim();
      if (!key) return;
      const existing = assignmentMap.get(key);
      if (!existing || new Date(a.created_at || 0) > new Date(existing.created_at || 0)) {
        assignmentMap.set(key, a);
      }
    });

    return rooms
      .map((room, index) => {
        const roomKey = String(room.roomNo || room.roomNumber || "").trim();
        const notification = notifMap.get(roomKey) || null;
        const assignment = assignmentMap.get(roomKey) || null;

        return {
          id: room.id || `row-${index}-${roomKey}`,
          roomNo: room.roomNo || room.roomNumber || fallback,
          roomType: room.roomType || room.type || "Accommodation",
          status: room.status || "Unknown",
          statusPill: statusPill(room.status),
          assignedTo:
            assignment?.assigned_to_name ||
            notification?.assignedTo ||
            room.assignee ||
            "No Housekeeper",
          assignedBy:
            assignment?.assigned_by_name ||
            notification?.assignedBy ||
            "Front Desk",
          duration: durationFromTimestamps(notification?.sentAt, notification?.dueAt),
          timeLeft: timeLeftLabel(notification?.dueAt),
          taskLabel:
            assignment?.task || roomTypeLabel(assignment?.task_type) ||
            notification?.taskLabel ||
            "Room Cleaning",
          sentAt: notification?.sentAt,
          dueAt: notification?.dueAt,
          isCompleted: isClean(room.status),
        };
      })
      .filter((entry) => entry.roomNo !== fallback)
      .sort((a, b) => {
        const aScore = a.isCompleted ? 2 : String(a.status).toLowerCase().includes("dirty") ? 0 : 1;
        const bScore = b.isCompleted ? 2 : String(b.status).toLowerCase().includes("dirty") ? 0 : 1;
        if (aScore !== bScore) return aScore - bScore;
        return String(a.roomNo).localeCompare(String(b.roomNo), undefined, { numeric: true });
      });
  }, [rooms, notifications, assignments]);

  const checkoutReadyRooms = useMemo(() => {
    return rooms
      .filter(isReadyForBooking)
      .map((room) => ({
        id: room.id || room.roomNo || room.roomNumber,
        roomNo: room.roomNo || room.roomNumber || fallback,
        roomType: room.roomType || room.type || "Accommodation",
        assignee: room.assignee || "No Housekeeper",
        status: room.status || "Unknown",
        statusPill: statusPill(room.status),
        floor: floorFromRoom(room.roomNo || room.roomNumber),
      }))
      .sort((a, b) => String(a.roomNo).localeCompare(String(b.roomNo), undefined, { numeric: true }));
  }, [rooms]);

  const PremiumTableWrapper = ({ sectionLabel, sectionLabelColor, title, description, countLabel, count, accentColor, children }) => (
    <div className="dashboard-card role-room-list overflow-hidden">
      <div className="flex flex-col gap-2 sm:gap-3 border-b border-slate-100 px-4 sm:px-5 lg:px-6 py-4 sm:py-5">
        <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2 sm:gap-3">
          <div>
            <div className={`text-[10px] font-bold uppercase tracking-[0.24em] ${sectionLabelColor}`}>{sectionLabel}</div>
            <h2 className="mt-1 text-[18px] sm:text-[20px] lg:text-[22px] font-bold text-slate-900">{title}</h2>
            <p className="mt-1 text-[13px] sm:text-[15px] lg:text-[17px] text-slate-500">{description}</p>
          </div>
          <div className={`rounded-full px-3.5 py-1.5 text-[13px] sm:text-[15px] font-bold whitespace-nowrap self-start sm:self-auto ${
            accentColor === "emerald"
              ? "bg-emerald-50 text-emerald-700 border border-emerald-100"
              : "bg-slate-100 text-slate-600"
          }`}>
            {count} {count === 1 ? "room" : countLabel}
          </div>
        </div>
      </div>
      {children}
    </div>
  );

  const MobileRoomCard = ({ row, fields }) => (
    <div className="rounded-[18px] sm:rounded-[20px] border border-slate-900/5 bg-white p-4 shadow-[0_2px_10px_rgba(15,23,42,0.03)] transition-all duration-200 active:shadow-[0_4px_16px_rgba(15,23,42,0.07)]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0 flex-1">
          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Room</p>
          <p className="mt-0.5 text-[15px] font-bold text-slate-900">{row.roomNo}</p>
        </div>
        <span className={`inline-flex shrink-0 rounded-full px-3 py-1.5 text-[12px] font-bold ${row.statusPill.cls}`}>
          {row.statusPill.label}
        </span>
      </div>

      <div className="my-3 border-t border-slate-100" />

      <div className="grid grid-cols-2 gap-x-4 gap-y-3">
        {fields.map(({ key, label, value }) => (
          <div key={key} className="min-w-0">
            <p className="text-[11px] font-medium text-slate-400">{label}</p>
            <p className="mt-0.5 text-[13px] sm:text-[14px] font-semibold text-slate-700 truncate">{value ?? row[key] ?? fallback}</p>
          </div>
        ))}
      </div>
    </div>
  );

  const buildAssignmentFields = (row) => [
    { label: "Room Type", value: row.roomType },
    { label: "Assigned To", value: row.assignedTo },
    { label: "Assigned By", value: row.assignedBy },
    { label: "Task", value: row.taskLabel },
    { label: "Duration", value: row.duration },
    { label: "Time Remaining", value: row.timeLeft ? row.timeLeft.text : fallback },
  ];

  const AssignmentTable = () => (
    <PremiumTableWrapper
      sectionLabel="Room Assignments"
      sectionLabelColor="text-blue-500"
      title="Full Assignment List"
      description="Review each room, assigned cleaner and time remaining."
      countLabel="rooms"
      count={assignmentEntries.length}
      accentColor="slate"
    >
      {/* ─── Mobile: Stacked Cards ─────────────────────────── */}
      <div className="md:hidden p-4">
        {assignmentEntries.length ? (
          <div className="space-y-3">
            {assignmentEntries.map((row) => (
              <MobileRoomCard
                key={row.id}
                row={row}
                fields={buildAssignmentFields(row)}
              />
            ))}
          </div>
        ) : (
          <div className="flex flex-col items-center gap-3 py-10">
            <FaClipboardList className="w-10 h-10 sm:w-12 sm:h-12 text-slate-300" />
            <p className="text-[16px] sm:text-[18px] lg:text-[20px] font-bold text-slate-500">No room assignments found.</p>
            <p className="text-[13px] sm:text-[15px] lg:text-[17px] text-slate-400 text-center">Assignments will appear here once rooms are mapped to housekeepers.</p>
          </div>
        )}
      </div>

      {/* ─── Tablet & Desktop: Table ───────────────────────── */}
      <div className="hidden md:block">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[900px]">
            <thead>
              <tr className="bg-slate-50/80">
                <th className="px-4 py-3.5 text-left text-[13px] sm:text-[14px] lg:text-[15px] font-semibold uppercase tracking-[0.15em] text-slate-500">Room No</th>
                <th className="px-4 py-3.5 text-left text-[13px] sm:text-[14px] lg:text-[15px] font-semibold uppercase tracking-[0.15em] text-slate-500">Room Type</th>
                <th className="px-4 py-3.5 text-left text-[13px] sm:text-[14px] lg:text-[15px] font-semibold uppercase tracking-[0.15em] text-slate-500">Assigned To</th>
                <th className="px-4 py-3.5 text-left text-[13px] sm:text-[14px] lg:text-[15px] font-semibold uppercase tracking-[0.15em] text-slate-500">Assigned By</th>
                <th className="px-4 py-3.5 text-left text-[13px] sm:text-[14px] lg:text-[15px] font-semibold uppercase tracking-[0.15em] text-slate-500">Task</th>
                <th className="px-4 py-3.5 text-left text-[13px] sm:text-[14px] lg:text-[15px] font-semibold uppercase tracking-[0.15em] text-slate-500">Duration</th>
                <th className="px-4 py-3.5 text-left text-[13px] sm:text-[14px] lg:text-[15px] font-semibold uppercase tracking-[0.15em] text-slate-500">Time Left</th>
                <th className="px-4 py-3.5 text-left text-[13px] sm:text-[14px] lg:text-[15px] font-semibold uppercase tracking-[0.15em] text-slate-500">Status</th>
              </tr>
            </thead>
            <tbody>
              {assignmentEntries.length ? (
                assignmentEntries.map((row, index) => (
                  <tr key={row.id || index} className="border-t border-slate-100 hover:bg-blue-50/60 transition-colors">
                    <td className="px-4 py-3.5 text-[15px] sm:text-[16px] lg:text-[17px] font-bold text-slate-900 whitespace-nowrap">{row.roomNo}</td>
                    <td className="px-4 py-3.5 text-[15px] sm:text-[16px] lg:text-[17px] text-slate-700 whitespace-nowrap">{row.roomType}</td>
                    <td className="px-4 py-3.5 text-[15px] sm:text-[16px] lg:text-[17px] text-slate-700 whitespace-nowrap">{row.assignedTo}</td>
                    <td className="px-4 py-3.5 text-[15px] sm:text-[16px] lg:text-[17px] text-slate-700 whitespace-nowrap">{row.assignedBy}</td>
                    <td className="px-4 py-3.5 text-[15px] sm:text-[16px] lg:text-[17px] text-slate-700 whitespace-nowrap">{row.taskLabel}</td>
                    <td className="px-4 py-3.5 text-[15px] sm:text-[16px] lg:text-[17px] text-slate-700 whitespace-nowrap">{row.duration}</td>
                    <td className="px-4 py-3.5 text-[15px] sm:text-[16px] lg:text-[17px] whitespace-nowrap">
                      {row.timeLeft ? <span className={row.timeLeft.cls}>{row.timeLeft.text}</span> : fallback}
                    </td>
                    <td className="px-4 py-3.5 whitespace-nowrap">
                      <span className={`inline-flex items-center rounded-full px-3 py-1.5 text-[13px] sm:text-[14px] lg:text-[15px] font-medium ${row.statusPill.cls}`}>
                        {row.statusPill.label}
                      </span>
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={8} className="px-5 py-12 sm:py-16 text-center">
                    <div className="flex flex-col items-center gap-3">
                      <FaClipboardList className="w-10 h-10 sm:w-12 sm:h-12 text-slate-300" />
                      <p className="text-[16px] sm:text-[18px] lg:text-[20px] font-bold text-slate-500">No room assignments found.</p>
                      <p className="text-[13px] sm:text-[15px] lg:text-[17px] text-slate-400">Assignments will appear here once rooms are mapped to housekeepers.</p>
                    </div>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </PremiumTableWrapper>
  );

  const CheckoutTable = () => (
    <PremiumTableWrapper
      sectionLabel="Checkout Availability"
      sectionLabelColor="text-emerald-500"
      title="Rooms Ready for New Booking"
      description="Clean rooms ready for the next guest."
      countLabel="rooms"
      count={checkoutReadyRooms.length}
      accentColor="emerald"
    >
      {/* ─── Mobile: Stacked Cards ─────────────────────────── */}
      <div className="md:hidden p-4">
        {checkoutReadyRooms.length ? (
          <div className="space-y-3">
            {checkoutReadyRooms.map((row) => (
              <MobileRoomCard
                key={row.id}
                row={row}
                fields={[
                  { key: "roomType", label: "Room Type" },
                  { key: "floor", label: "Floor" },
                  { key: "assignee", label: "Last Assignee" },
                ]}
              />
            ))}
          </div>
        ) : (
          <div className="flex flex-col items-center gap-3 py-10">
            <FaCheckCircle className="w-10 h-10 sm:w-12 sm:h-12 text-slate-300" />
            <p className="text-[16px] sm:text-[18px] lg:text-[20px] font-bold text-slate-500">No rooms are ready for booking.</p>
            <p className="text-[13px] sm:text-[15px] lg:text-[17px] text-slate-400 text-center">Clean rooms ready for new bookings will appear here.</p>
          </div>
        )}
      </div>

      {/* ─── Tablet & Desktop: Table ───────────────────────── */}
      <div className="hidden md:block">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px]">
            <thead>
              <tr className="bg-slate-50/80">
                <th className="px-4 py-3.5 text-left text-[13px] sm:text-[14px] lg:text-[15px] font-semibold uppercase tracking-[0.15em] text-slate-500">Room No</th>
                <th className="px-4 py-3.5 text-left text-[13px] sm:text-[14px] lg:text-[15px] font-semibold uppercase tracking-[0.15em] text-slate-500">Room Type</th>
                <th className="px-4 py-3.5 text-left text-[13px] sm:text-[14px] lg:text-[15px] font-semibold uppercase tracking-[0.15em] text-slate-500">Floor</th>
                <th className="px-4 py-3.5 text-left text-[13px] sm:text-[14px] lg:text-[15px] font-semibold uppercase tracking-[0.15em] text-slate-500">Status</th>
                <th className="px-4 py-3.5 text-left text-[13px] sm:text-[14px] lg:text-[15px] font-semibold uppercase tracking-[0.15em] text-slate-500">Last Assignee</th>
              </tr>
            </thead>
            <tbody>
              {checkoutReadyRooms.length ? (
                checkoutReadyRooms.map((row, index) => (
                  <tr key={row.id || index} className="border-t border-slate-100 hover:bg-emerald-50/40 transition-colors">
                    <td className="px-4 py-3.5 text-[15px] sm:text-[16px] lg:text-[17px] font-bold text-slate-900">{row.roomNo}</td>
                    <td className="px-4 py-3.5 text-[15px] sm:text-[16px] lg:text-[17px] text-slate-700">{row.roomType}</td>
                    <td className="px-4 py-3.5 text-[15px] sm:text-[16px] lg:text-[17px] text-slate-700">{row.floor}</td>
                    <td className="px-4 py-3.5">
                      <span className={`inline-flex items-center rounded-full px-3 py-1.5 text-[13px] sm:text-[14px] lg:text-[15px] font-medium ${row.statusPill.cls}`}>
                        {row.statusPill.label}
                      </span>
                    </td>
                    <td className="px-4 py-3.5 text-[15px] sm:text-[16px] lg:text-[17px] text-slate-700">{row.assignee}</td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={5} className="px-5 py-12 sm:py-16 text-center">
                    <div className="flex flex-col items-center gap-3">
                      <FaCheckCircle className="w-10 h-10 sm:w-12 sm:h-12 text-slate-300" />
                      <p className="text-[16px] sm:text-[18px] lg:text-[20px] font-bold text-slate-500">No rooms are ready for booking.</p>
                      <p className="text-[13px] sm:text-[15px] lg:text-[17px] text-slate-400">Clean rooms ready for new bookings will appear here.</p>
                    </div>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </PremiumTableWrapper>
  );
  return <>
    <RoleDashboardShell badge="Housekeeping" title="Room assignments"
      description="Track cleaning progress, room readiness and staff assignments."
      onRefresh={load} error={[loadError,error].filter(Boolean).join(" ")} loading={loading}
      stats={[
        { label:"Dirty rooms", value:dirtyCount, note:"Cleaning needed", icon:FaBroom, tone:"rose" },
        { label:"Ready", value:cleanCount, note:"Clean and available", icon:FaCheckCircle, tone:"emerald" },
        { label:"In progress", value:inProgressCount, note:"Cleaning underway", icon:FaTasks, tone:"amber" },
        { label:"Assigned", value:assignedCount, note:"Housekeeper assigned", icon:FaUserClock, tone:"cyan" },
      ]}
      quickActions={[
        { label:"Housekeeping", helper:"Update room status.", route:"/housekeeping", icon:FaBroom, tone:"cyan" },
        { label:"Assignments", helper:"Review tasks and progress.", route:"/assignments", icon:FaTasks, tone:"emerald" },
        { label:"My Attendance", helper:"Review attendance records.", route:"/my-attendance", icon:FaClipboardList, tone:"amber" },
        { label:"My Profile", helper:"View account details.", route:"/profile", icon:FaCheckCircle, tone:"violet" },
      ]}
      insights={[{label:"Ready for booking", value:cleanCount}, ...Array.from(floorMap, ([label,value])=>({label,value,note:"Rooms on this floor"}))]}
    />
    <div className="role-dashboard mt-4"><AssignmentTable /><CheckoutTable /></div>
  </>;
};

export default HousekeepingDashboard;
