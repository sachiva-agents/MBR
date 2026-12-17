# Review of 75 previously unmatched routes

Proposed handling by workflow. Retained endpoints have no new direct control. This review does not establish runtime equivalence.

Method | Paths | Decision
---|---|---
DELETE | /api/attendance/:id | Retain attendance history and use corrections
DELETE | /api/employees/:id, /api/employee/:id | Deactivate employees to preserve payroll links
DELETE | /api/hotel/folio/entry/:entryId, /api/booking/folio/entry/:entryId | Keep financial corrections auditable without direct deletion
DELETE | /api/housekeeping/lost-found/:id | Retain lost property history
DELETE | /api/notifications/:id, /api/notification/:id | Prefer marking read
DELETE | /api/roles/:id | Keep assigned roles intact
PATCH | /api/attendance/:id | Use attendance workflow for changes
PATCH | /api/invoices/payment-status/:id, /api/invoice/payment-status/:id | Derive payment state from settlements
PATCH | /api/payroll/payments/:id | Use payroll settlement workflow
POST | /api/attendance/mark | Use existing attendance submission
POST | /api/hotel/notify/:bookingId, /api/booking/notify/:bookingId | Avoid duplicate guest messages
POST | /api/hotel/rooms/validate-availability, /api/booking/rooms/validate-availability | Keep server availability checks authoritative
PUT | /api/attendance/:id | Alternate attendance edit
PUT | /api/employees/:id, /api/employee/:id | Use existing staff editor
PUT | /api/hotel/booking/:id, /api/booking/booking/:id | Use current booking update flow
PUT | /api/roles/:id | Use existing permission editor
PUT | /api/users/me | Separate profile editing requires field policy
GET | /api/accounts | Summary alias
GET | /api/attendance/payroll | Use payroll page calculations
GET | /api/banquet/bookings | Use banquet booking workflow
GET | /api/banquet/config | Use existing event configuration
GET | /api/banquet/halls | Use venue selection workflow
GET | /api/chef | Use kitchen order board
GET | /api/employees/attendance/employees, /api/employee/attendance/employees | Use employee list
GET | /api/employees/employees, /api/employee/employees | Use employee list
GET | /api/hotel, /api/booking | Use hotel dashboard data
GET | /api/hotel/communication, /api/booking/communication | Keep communication history separate from booking load
GET | /api/hotel/guests/search, /api/booking/guests/search | Use current guest search and paging
GET | /api/hotel/room-tariff, /api/booking/room-tariff | Use current pricing workflow
GET | /api/hotel/rooms, /api/booking/rooms | Use room list workflow
GET | /api/hotel/rooms-availability, /api/booking/rooms-availability | Use dated availability workflow
GET | /api/kitchen | Use kitchen order board
GET | /api/reports | Use specific report queries
GET | /api/restaurant | Use restaurant dashboard queries
GET | /api/restaurant/bill | Use payment board
GET | /api/restaurant/payment | Use payment board
GET | /api/restaurant/payment-bills | Use payment board
GET | /api/restaurant/room-items | Use consolidated room items
GET | /api/salary/employees | Use salary list
GET | /api/accounts/payment-settings/:id | Use settings collection
GET | /api/accounts/transactions/:id | Connected to excluded journal inspection
GET | /api/hotel/booking/:id, /api/booking/booking/:id | Use booking editor data
GET | /api/housekeeping/inspections/:id | Use inspection list
GET | /api/payroll/payments/:id | Use payroll payment list
GET | /api/roles/:id | Use role list
GET | /api/salary/:userId | Use salary collection for administration
GET | /api/users/:id | Use staff directory
GET | /api/inventory/:id | Use inventory collection
GET | /api/inventory/chef-issues/:id | Use issue list
GET | /api/inventory/items | Item list alias
GET | /api/inventory/menu-items | Item list alias
GET | /api/inventory/menu-list | Item list alias
GET | /api/inventory/reports | Use specific inventory reports
GET | /api/inventory/vendors | Vendor inward alias
POST | /api/inventory/purchases | Vendor inward creation alias
POST | /api/inventory/stock | Stock adjustment alias
POST | /api/inventory/stock-action | Stock adjustment alias
DELETE | /api/chef/orders/:id | Preserve kitchen order history
DELETE | /api/room-service/menu/:id, /api/roomservice/menu/:id | Manage items in menu administration
GET | /api/room-service/bill/:roomNumber, /api/roomservice/bill/:roomNumber | Use payment board
GET | /api/room-service/order-items/:orderId, /api/roomservice/order-items/:orderId | Use consolidated room service data
GET | /api/room-service/order/:roomNumber, /api/roomservice/order/:roomNumber | Use room service board
PUT | /api/chef/orders/:id/cancel | Avoid additional kitchen cancellation path
PUT | /api/chef/orders/:id/save | Use existing order workflow
PUT | /api/room-service/order/:orderId/status, /api/roomservice/order/:orderId/status | Use order status workflow
GET | /api/salary/me | Connected to private pay details
GET | /api/salary/me/attendance | Connected to private calculated earnings
GET | /api/accounts/dashboard | Summary alias
GET | /api/dashboard | Use role dashboards
GET | /api/hotel/payment-history, /api/booking/payment-history | Use guest folio and payments
GET | /api/invoices/:customerId/pdf, /api/invoice/:customerId/pdf | Use current invoice print flow
GET | /api/report/daywise | Use current date filters
GET | /api/report/items | Use item reports
GET | /api/reports/data | Use specific report queries
GET | /api/health | Operational monitoring only
