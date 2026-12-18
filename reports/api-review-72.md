# Review of the 72 API definitions without direct callers

Scope follows the [module descriptions](../README.md#modules), the Express route registrations and the [frontend request inventory](frontend-contract.md). This supersedes the preliminary [75-route proposal](api-disposition.md). The earlier three connections were personal salary, personal attendance earnings and journal review.

Policy 11 / Workflow 22 / Connected 5 / Shared 33 / Operations 1

Connected means a new screen action. Shared means the same final handler is already called, including the stock-action alias after this change. Workflow means the existing user task has a separate implementation. Policy means an additional business decision would be needed to expose the operation. Operations covers readiness monitoring. No routes were removed. These are engineering recommendations based on project evidence. The owner has not approved a retention policy or an access change.

See [role checks](role-gates.csv), [read observations](api-reads.json) and [write observations](write-coverage.md) for separate test evidence. A route match alone does not prove end-to-end behavior.

ID | Original method and paths | Decision | Current frontend evidence | Reason
---|---|---|---|---
1 | DELETE /api/attendance/:id | Policy | POST /api/attendance in pages/Attendance.jsx:290 | Daily marking supports corrections. Deleting attendance can affect payroll.
2 | DELETE /api/employees/:id, /api/employee/:id | Policy | PATCH /api/employees/:id in pages/Employees.jsx:174 | Staff administration supports changes in place. Permanent deletion affects employee history.
3 | DELETE /api/hotel/folio/entry/:entryId, /api/booking/folio/entry/:entryId | Policy | POST /api/hotel/folio/:bookingId in components/Hotel/FolioView.jsx:136 | Keep financial adjustments visible. Removing a linked restaurant charge could leave the originating bill settled.
4 | DELETE /api/housekeeping/lost-found/:id | Policy | PUT /api/housekeeping/lost-found/:id in components/Housekeeping/LostFoundModal.jsx:68 | Update custody and claim status. No purge requirement in the housekeeping description.
5 | DELETE /api/notifications/:id, /api/notification/:id | Policy | POST /api/notifications/:id/read in components/Dashboard/NotificationBell.jsx:75 | Reading or marking all read handles the staff inbox. Deletion is a separate retention decision.
6 | DELETE /api/roles/:id | Policy | PATCH /api/roles/:id in pages/Payroll.jsx:655 | Role editing and permission management are wired. Removing roles from staff needs a reassignment decision.
7 | PATCH /api/attendance/:id | Workflow | POST /api/attendance in pages/Attendance.jsx:290 | Attendance submits daily changes through the employee and date workflow.
8 | PATCH /api/invoices/payment-status/:id, /api/invoice/payment-status/:id | Policy | GET /api/accounts/payment-history in pages/Accounts.jsx:832 | Payment capture records actual collections. A direct status override is a separate reconciliation decision.
9 | PATCH /api/payroll/payments/:id | Connected | PATCH /api/payroll/payments/:id in pages/Payroll.jsx:159 | Admin corrects basic pay, allowances and deductions on a draft. Stale amount changes are rejected.
10 | POST /api/attendance/mark | Shared | POST /api/attendance in pages/Attendance.jsx:290 | Same final Express handler. Access rules and request context may differ.
11 | POST /api/hotel/notify/:bookingId, /api/booking/notify/:bookingId | Policy | POST /api/hotel/guest in components/Hotel/BookingFlow.jsx:3483 | Booking already initiates confirmation. A resend button could duplicate customer messages.
12 | POST /api/hotel/rooms/validate-availability, /api/booking/rooms/validate-availability | Workflow | GET /api/hotel/rooms/setup in pages/Assignments.jsx:303 | The booking screen reads dated availability and the server checks overlap on save. A separate preflight cannot reserve a room.
13 | PUT /api/attendance/:id | Workflow | POST /api/attendance in pages/Attendance.jsx:290 | The date-based mark operation covers daily corrections without another attendance editor.
14 | PUT /api/employees/:id, /api/employee/:id | Shared | PATCH /api/employees/:id in pages/Employees.jsx:174 | Same final Express handler. Access rules and request context may differ.
15 | PUT /api/hotel/booking/:id, /api/booking/booking/:id | Workflow | PUT /api/hotel/full-booking/:id in components/Dashboard/Stayover.jsx:666 | The full editor includes guest contact and stay details. This narrower update accepts guest name and mobile.
16 | PUT /api/roles/:id | Shared | PATCH /api/roles/:id in pages/Payroll.jsx:655 | Same final Express handler. Access rules and request context may differ.
17 | PUT /api/users/me | Policy | PUT /api/users/:id in pages/User.jsx:213 | User administration handles identity edits. Self-service phone, avatar and password changes exist. Self-editing login email needs an ownership decision.
18 | GET /api/accounts | Shared | GET /api/accounts/summary in pages/Accounts.jsx:720 | Same final Express handler. Access rules and request context may differ.
19 | GET /api/attendance/payroll | Workflow | GET /api/payroll/estimate/:employeeId in pages/Payroll.jsx:187 | Salary estimates use the selected employee and month. Attendance reports support date-based review.
20 | GET /api/banquet/bookings | Workflow | GET /api/banquet in pages/Accounts.jsx:777 | The banquet dashboard already returns bookings.
21 | GET /api/banquet/config | Workflow | GET /api/banquet in pages/Accounts.jsx:777 | The dashboard supplies pricing configuration. Changes use PUT /banquet/config.
22 | GET /api/banquet/halls | Workflow | GET /api/banquet in pages/Accounts.jsx:777 | Hall setup and selection use the dashboard hall collection.
23 | GET /api/chef | Shared | GET /api/chef/orders in services/chefService.js:5 | Same final Express handler. Access rules and request context may differ.
24 | GET /api/employees/attendance/employees, /api/employee/attendance/employees | Shared | GET /api/employees in pages/Employees.jsx:81 | Same final Express handler. Access rules and request context may differ.
25 | GET /api/employees/employees, /api/employee/employees | Shared | GET /api/employees in pages/Employees.jsx:81 | Same final Express handler. Access rules and request context may differ.
26 | GET /api/hotel, /api/booking | Shared | GET /api/hotel/all-bookings in pages/AccountsDashboard.jsx:52 | Same final Express handler. Access rules and request context may differ.
27 | GET /api/hotel/communication, /api/booking/communication | Shared | GET /api/hotel/booking-history in pages/AccountsDashboard.jsx:53 | Same final Express handler. Access rules and request context may differ.
28 | GET /api/hotel/guests/search, /api/booking/guests/search | Workflow | GET /api/hotel/guests in components/Hotel/GuestProfile.jsx:93 | The guest directory and profile workflow already handle guest lookup.
29 | GET /api/hotel/room-tariff, /api/booking/room-tariff | Shared | GET /api/hotel/booking-history in pages/AccountsDashboard.jsx:53 | Same final Express handler. Access rules and request context may differ.
30 | GET /api/hotel/rooms, /api/booking/rooms | Shared | GET /api/hotel/rooms/setup in pages/Assignments.jsx:303 | Same final Express handler. Access rules and request context may differ.
31 | GET /api/hotel/rooms-availability, /api/booking/rooms-availability | Shared | GET /api/hotel/rooms/setup in pages/Assignments.jsx:303 | Same final Express handler. Access rules and request context may differ.
32 | GET /api/kitchen | Shared | GET /api/kitchen/orders in services/restaurantService.js:165 | Same final Express handler. Access rules and request context may differ.
33 | GET /api/reports | Shared | GET /api/reports/summary in pages/Reports.jsx:580 | Same final Express handler. Access rules and request context may differ.
34 | GET /api/restaurant | Shared | GET /api/restaurant/bills in pages/AccountsDashboard.jsx:55 | Same final Express handler. Access rules and request context may differ.
35 | GET /api/restaurant/bill | Shared | GET /api/restaurant/bills in pages/AccountsDashboard.jsx:55 | Same final Express handler. Access rules and request context may differ.
36 | GET /api/restaurant/payment | Shared | GET /api/restaurant/bills in pages/AccountsDashboard.jsx:55 | Same final Express handler. Access rules and request context may differ.
37 | GET /api/restaurant/payment-bills | Shared | GET /api/restaurant/bills in pages/AccountsDashboard.jsx:55 | Same final Express handler. Access rules and request context may differ.
38 | GET /api/restaurant/room-items | Shared | GET /api/restaurant/order in services/restaurantService.js:76 | Same final Express handler. Access rules and request context may differ.
39 | GET /api/salary/employees | Shared | GET /api/employees in pages/Employees.jsx:81 | Same final Express handler. Access rules and request context may differ.
40 | GET /api/accounts/payment-settings/:id | Workflow | GET /api/accounts/payment-settings in pages/Accounts.jsx:831 | Payment settings use the collection and update a selected record by ID.
41 | GET /api/hotel/booking/:id, /api/booking/booking/:id | Workflow | GET /api/hotel/full-booking/:id in pages/Dashboard.jsx:707 | The full detail screen needs room, guest and payment context.
42 | GET /api/housekeeping/inspections/:id | Workflow | GET /api/housekeeping/inspections in components/Housekeeping/InspectionChecklistModal.jsx:51 | The inspection list provides recorded inspections without a standalone detail page.
43 | GET /api/payroll/payments/:id | Connected | GET /api/payroll/payments/:id in pages/Payroll.jsx:144 | Load a fresh draft and confirm its status before opening the editor.
44 | GET /api/roles/:id | Workflow | GET /api/roles/:id/permissions in pages/Payroll.jsx:759 | Role rows supply names and the permission editor fetches the individual grants.
45 | GET /api/salary/:userId | Workflow | GET /api/salary in pages/SalaryManagement.jsx:247 | Payroll uses the administrative collection. Personal salary uses /salary/me.
46 | GET /api/users/:id | Workflow | GET /api/users in pages/Assignments.jsx:268 | User administration selects from the directory. Personal details use /users/me.
47 | GET /api/inventory/:id | Connected | GET /api/inventory/:id in pages/InventoryItemsPage.jsx:302 | Fetch the latest quantity and reorder level before editing or adjusting stock.
48 | GET /api/inventory/chef-issues/:id | Workflow | GET /api/inventory/chef-issues in pages/AdminChefIssuesPage.jsx:31 | Issue review and return use the collection and the selected issue ID.
49 | GET /api/inventory/items | Shared | GET /api/inventory in pages/InventoryHubPage.jsx:52 | Same final Express handler. Access rules and request context may differ.
50 | GET /api/inventory/menu-items | Shared | GET /api/inventory in pages/InventoryHubPage.jsx:52 | Same final Express handler. Access rules and request context may differ.
51 | GET /api/inventory/menu-list | Shared | GET /api/inventory in pages/InventoryHubPage.jsx:52 | Same final Express handler. Access rules and request context may differ.
52 | GET /api/inventory/reports | Shared | GET /api/inventory/stock-ledger in pages/InventoryReportsPage.jsx:115 | Same final Express handler. Access rules and request context may differ.
53 | GET /api/inventory/vendors | Shared | GET /api/inventory/vendor-inwards in components/Inventory/InventoryDashboard.jsx:4182 | Same final Express handler. Access rules and request context may differ.
54 | POST /api/inventory/purchases | Shared | POST /api/inventory/vendor-inwards in components/Inventory/InventoryDashboard.jsx:2909 | Same final Express handler. Access rules and request context may differ.
55 | POST /api/inventory/stock | Connected | POST /api/inventory/stock in pages/InventoryItemsPage.jsx:321 | Record stock in or out with a reason. Item edits no longer submit stock.
56 | POST /api/inventory/stock-action | Shared | POST /api/inventory/stock in pages/InventoryItemsPage.jsx:321 | Same final Express handler. Access rules and request context may differ.
57 | DELETE /api/chef/orders/:id | Shared | DELETE /api/kitchen/orders/:id in services/restaurantService.js:180 | Same final Express handler. Access rules and request context may differ.
58 | DELETE /api/room-service/menu/:id, /api/roomservice/menu/:id | Policy | GET /api/room-service/menu in services/roomService.js:28 | Room service has a separate menu store. No requirement to remove historical menu references from the POS.
59 | GET /api/room-service/bill/:roomNumber, /api/roomservice/bill/:roomNumber | Connected | GET /api/room-service/bill/:roomNumber in components/Restaurant/Roomitem.jsx:81 | On-demand pending order preview includes items, tax and total. No per-room request on page load.
60 | GET /api/room-service/order-items/:orderId, /api/roomservice/order-items/:orderId | Workflow | GET /api/room-service/bill/:roomNumber in components/Restaurant/Roomitem.jsx:81 | The pending bill returns the items and quantities in one request.
61 | GET /api/room-service/order/:roomNumber, /api/roomservice/order/:roomNumber | Workflow | GET /api/room-service/bill/:roomNumber in components/Restaurant/Roomitem.jsx:81 | The preview also returns order ID and status for the room.
62 | PUT /api/chef/orders/:id/cancel | Shared | PUT /api/kitchen/orders/:id/cancel in services/restaurantService.js:175 | Same final Express handler. Access rules and request context may differ.
63 | PUT /api/chef/orders/:id/save | Shared | PUT /api/kitchen/orders/:id/save in services/restaurantService.js:185 | Same final Express handler. Access rules and request context may differ.
64 | PUT /api/room-service/order/:orderId/status, /api/roomservice/order/:orderId/status | Policy | POST /api/room-service-delivery/mark-delivered/:assignmentId in services/restaurantService.js:145 | Assigned delivery and kitchen actions already track fulfillment. A generic status override could bypass that sequence.
65 | GET /api/accounts/dashboard | Shared | GET /api/accounts/summary in pages/Accounts.jsx:720 | Same final Express handler. Access rules and request context may differ.
66 | GET /api/dashboard | Shared | GET /api/dashboard/metrics in pages/AccountsDashboard.jsx:50 | Same final Express handler. Access rules and request context may differ.
67 | GET /api/hotel/payment-history, /api/booking/payment-history | Shared | GET /api/hotel/all-bookings in pages/AccountsDashboard.jsx:52 | Same final Express handler. Access rules and request context may differ.
68 | GET /api/invoices/:customerId/pdf, /api/invoice/:customerId/pdf | Workflow | GET /api/invoice/:customerId in pages/CustomerInvoicePage.jsx:68 | CustomerInvoicePage renders print and downloaded A4 PDF from the same sheet as specified in the README.
69 | GET /api/report/daywise | Workflow | GET /api/accounts/payment-history in pages/Accounts.jsx:832 | DaywiseCollection combines payment history and transactions for each date range.
70 | GET /api/report/items | Workflow | GET /api/reports-suite/item-wise in pages/reports/ReportsSuite.jsx:270 | The reporting suite already provides an item-wise report.
71 | GET /api/reports/data | Workflow | GET /api/reports/summary in pages/Reports.jsx:580 | Summary and dedicated reports-suite endpoints cover the report screens. No standalone generic data browser specified.
72 | GET /api/health | Operations | Deployment | Health and readiness are deployment checks. Keep them outside staff screens.
