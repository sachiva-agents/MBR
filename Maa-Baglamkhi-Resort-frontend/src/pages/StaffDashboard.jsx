import { useContext } from "react";
import { SessionContext } from "../components/ProtectedRoute";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  FaBell,
  FaIdBadge,
  FaTasks,
  FaUserCheck,
} from "react-icons/fa";

import API from "../api";
import { localDate } from "../utils/localDate";
import { getDashboardNotifications } from "../components/Dashboard/dashboardNotifications";
import RoleDashboardShell from "../components/roleDashboards/RoleDashboardShell";
import useDashboardAutoRefresh from "../hooks/useDashboardAutoRefresh";

const todayISO = () => localDate();

function PersonalPay() {
  const [detail, setDetail] = useState(null);
  async function toggle() {
    if (detail) return setDetail(null);
    setDetail({ loading: true });
    const month = todayISO().slice(0, 7);
    try {
      const [salary, attendance] = await Promise.all([
        API.get("/salary/me"),
        API.get("/salary/me/attendance", { params: { month } }),
      ]);
      setDetail({ base: salary.data.salary, ...attendance.data });
    } catch {
      setDetail({ error: true });
    }
  }
  const money = value => Number(value).toLocaleString("en-IN", { style: "currency", currency: "INR" });
  return <section className="rounded-xl border bg-white p-4 text-sm">
    <button type="button" className="font-semibold text-teal-800" onClick={toggle}
      disabled={detail?.loading} aria-expanded={!!detail}>
      {detail ? "Hide pay details" : "Show my pay this month"}
    </button>
    <div aria-live="polite">
      {detail?.loading && "Loading pay details..."}
      {detail?.error && "Pay details unavailable. Close and reopen to retry."}
      {detail?.employee && (detail.employee.employeeId ?
        <p>{detail.month} | Monthly base {money(detail.base)} | Attendance records {detail.attendanceRecords.length} | Calculated earnings {money(detail.totalPaid)}</p>
        : <p>No linked employee record.</p>)}
    </div>
  </section>;
}

const StaffDashboard = () => {
  const cleaner = (useContext(SessionContext)?.role || localStorage.getItem("role")) === "cleaner";
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [attendance, setAttendance] = useState([]);
  const [assignments, setAssignments] = useState([]);
  const [notifications, setNotifications] = useState([]);

  const load = useCallback(async (silent = false) => {
    try {
      if (!silent) setLoading(true);
      setError("");

      const results = await Promise.allSettled([
        API.get("/attendance/me", { params: { date: todayISO() } }),
        API.get("/assignments"),
      ]);

      const [attendanceRes, assignmentRes] = results;
      if (attendanceRes.status === "fulfilled") setAttendance(attendanceRes.value.data || []);
      if (assignmentRes.status === "fulfilled") setAssignments(assignmentRes.value.data || []);

      if (attendanceRes.status !== "fulfilled" || assignmentRes.status !== "fulfilled") {
        setError("Some attendance or task data could not be refreshed.");
      }
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  useDashboardAutoRefresh(load);

  useEffect(() => {
    const syncNotifications = () => {
      setNotifications(getDashboardNotifications());
    };

    syncNotifications();
    window.addEventListener("dashboard-notifications-updated", syncNotifications);
    window.addEventListener("storage", syncNotifications);

    return () => {
      window.removeEventListener("dashboard-notifications-updated", syncNotifications);
      window.removeEventListener("storage", syncNotifications);
    };
  }, []);

  const myAttendance = attendance[0];
  const completedTasks = assignments.filter(
    (item) => String(item.status || "").toLowerCase() === "completed"
  ).length;
  const todaysAnnouncements = notifications.filter(
    (item) => String(item.createdAt || "").slice(0, 10) === todayISO()
  ).length;

  const stats = useMemo(() => [
    {
      label: "Attendance Summary",
      value: myAttendance?.status || "Not Marked",
      note: "Today's personal attendance status.",
      icon: FaUserCheck,
      tone: "cyan",
    },
    {
      label: "Assigned Work",
      value: assignments.length,
      note: "Tasks currently mapped to this staff account.",
      icon: FaTasks,
      tone: "emerald",
    },
    {
      label: "Announcements",
      value: todaysAnnouncements,
      note: "Dashboard notifications aur reminders visible today.",
      icon: FaBell,
      tone: "amber",
    },
    {
      label: "Completed Tasks",
      value: completedTasks,
      note: "Assignments already closed by this staff account.",
      icon: FaIdBadge,
      tone: "violet",
    },
  ], [assignments.length, completedTasks, myAttendance?.status, todaysAnnouncements]);

  const insights = useMemo(() => [
    {
      label: "Check-In Time",
      value: myAttendance?.checkIn || "--",
      note: "Today's recorded check-in timing.",
    },
    {
      label: "Check-Out Time",
      value: myAttendance?.checkOut || "--",
      note: "Today's current check-out value, if available.",
    },
    {
      label: "Pending Tasks",
      value: assignments.filter((item) => !["completed", "cancelled"].includes(String(item.status || "").toLowerCase())).length,
      note: "Assignments still waiting to be completed.",
    },
  ], [assignments, myAttendance?.checkIn, myAttendance?.checkOut]);

  const table = useMemo(() => ({
    eyebrow: "My Workboard",
    title: "Assigned tasks",
    meta: `${assignments.length} tasks`,
    columns: [
      { key: "room_number", label: "Room" },
      { key: "task_type", label: "Task" },
      { key: "status", label: "Status" },
      { key: "assigned_by_name", label: "Assigned By" },
    ],
    rows: assignments.slice(0, 8),
    emptyText: "No tasks assigned to this staff account.",
  }), [assignments]);

  return (
    <RoleDashboardShell
      badge={cleaner ? "Housekeeping" : "Staff Workspace"}
      title={cleaner ? "My cleaning assignments" : "My work and attendance"}
      description="Open My Assignments to start a task or mark it complete."
      stats={stats}
      quickActions={[
        { label: "My Attendance", helper: "Attendance panel kholkar current records dekhein.", route: "/my-attendance", icon: FaUserCheck, tone: "cyan" },
        { label: "My Assignments", helper: "Assigned tasks aur completion flow manage karein.", route: "/assignments", icon: FaTasks, tone: "emerald" },
        { label: "My Profile", helper: "Personal profile aur account details open karein.", route: "/profile", icon: FaIdBadge, tone: "violet" },
        { label: "Task notifications", helper: "Review updates on your assignments.", route: "/assignment-notification", icon: FaBell, tone: "amber" },
      ]}
      insights={insights}
      table={table}
      onRefresh={load}
      loading={loading}
      error={error}
    >
      <PersonalPay />
    </RoleDashboardShell>
  );
};

export default StaffDashboard;
