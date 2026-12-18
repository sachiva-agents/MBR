# Express route and frontend request inventory

Route matching only. No application handlers executed. Dynamic paths use representative IDs. A source reference does not guarantee a reachable UI action.

Method | Route | Coverage | Frontend references
---|---|---|---
POST | /api/auth/login | Matched | pages/Login.jsx:118 /auth/login, pages/Login.jsx:136 /auth/login
POST | /api/auth/register | Matched | pages/Register.jsx:48 /auth/register
GET | /api/auth/me | Matched | App.jsx:408 /auth/me, components/ProtectedRoute.jsx:36 /auth/me, components/RoleHomeRedirect.jsx:25 /auth/me, pages/User.jsx:46 /auth/me
GET | /api/users/me | Matched | pages/Profile.jsx:54 /users/me
PUT | /api/users/me | No direct caller |
PUT | /api/users/me/phone | Matched | pages/Profile.jsx:276 /users/me/phone
POST | /api/users/change-password | Matched | pages/Profile.jsx:245 /users/change-password
PUT | /api/users/me/avatar | Matched | pages/Profile.jsx:198 /users/me/avatar
POST | /api/users | Matched | components/Createuser/CreateUser.jsx:30 /users
GET | /api/users | Matched | pages/Assignments.jsx:268 /users, pages/Dashboard.jsx:196 /users, pages/User.jsx:62 /users, services/userService.js:5 /users, components/Dashboard/Stayover.jsx:154 /users, components/Housekeeping/Housekeeping.jsx:134 /users
GET | /api/users/:id | No direct caller |
DELETE | /api/users/:id | Matched | pages/User.jsx:103 /users/:param
PUT | /api/users/:id | Matched | pages/User.jsx:213 /users/:param
POST | /api/hotel/guest | Matched | components/Hotel/BookingFlow.jsx:3483 /hotel/guest, components/Hotel/Guest.jsx:227 /hotel/guest
POST | /api/hotel/other-booking/:id | Matched | components/Hotel/BookingFlow.jsx:3520 /hotel/other-booking/:param, components/Hotel/otherBooking.jsx:170 /hotel/other-booking/:param
POST | /api/hotel/reference/:id | Matched | components/Hotel/BookingFlow.jsx:3530 /hotel/reference/:param, components/Hotel/Reference.jsx:59 /hotel/reference/:param
POST | /api/hotel/company/:id | Matched | components/Hotel/BookingFlow.jsx:3535 /hotel/company/:param, components/Hotel/company.jsx:98 /hotel/company/:param
POST | /api/hotel/pax/:id | Matched | components/Hotel/BookingFlow.jsx:3603 /hotel/pax/:param, components/Hotel/Pax.jsx:125 /hotel/pax/:param, components/Hotel/RoomTariff.jsx:188 /hotel/pax/:param
POST | /api/hotel/room-tariff/:id | Matched | components/Hotel/BookingFlow.jsx:3545 /hotel/room-tariff/:param, components/Hotel/RoomTariff.jsx:205 /hotel/room-tariff/:param
POST | /api/hotel/advance/:id | Matched | components/Hotel/Advance.jsx:128 /hotel/advance/:param, components/Hotel/BookingFlow.jsx:3554 /hotel/advance/:param, components/Hotel/BookingFlow.jsx:3904 /hotel/advance/:param, components/Hotel/CollectPayment.jsx:104 /hotel/advance/:param
GET | /api/hotel/all-bookings | Matched | pages/AccountsDashboard.jsx:52 /hotel/all-bookings, pages/Dashboard.jsx:195 /hotel/all-bookings, pages/Hotel.jsx:308 /hotel/all-bookings, pages/ManagerDashboard.jsx:37 /hotel/all-bookings, pages/ReceptionDashboard.jsx:42 /hotel/all-bookings, pages/Reports.jsx:201 /hotel/all-bookings, components/Dashboard/Stayover.jsx:152 /hotel/all-bookings, components/Hotel/AllBooking.jsx:212 /hotel/all-bookings, components/Hotel/BookingFlow.jsx:2393 /hotel/all-bookings, components/Hotel/BookingFlow.jsx:2555 /hotel/all-bookings, components/Hotel/Communication.jsx:187 /hotel/all-bookings, components/Hotel/OccupancyForecast.jsx:59 /hotel/all-bookings, components/Hotel/Room.jsx:175 /hotel/all-bookings, components/Restaurant/Roomitem.jsx:145 /hotel/all-bookings
GET | /api/hotel | No direct caller |
GET | /api/hotel/payment-history | No direct caller |
GET | /api/hotel/room-tariff | No direct caller |
GET | /api/hotel/communication | No direct caller |
GET | /api/hotel/booking/:id | No direct caller |
GET | /api/hotel/wizard/:id | Matched | components/Hotel/CollectPayment.jsx:35 /hotel/wizard/:param, components/Hotel/RoomTariff.jsx:60 /hotel/wizard/:param
GET | /api/hotel/rooms/setup | Matched | pages/Assignments.jsx:303 /hotel/rooms/setup, pages/Dashboard.jsx:194 /hotel/rooms/setup, pages/Hotel.jsx:306 /hotel/rooms/setup, components/Hotel/BookingFlow.jsx:2393 /hotel/rooms/setup, components/Hotel/BookingFlow.jsx:5127 /hotel/rooms/setup, components/Hotel/GroupBooking.jsx:149 /hotel/rooms/setup, components/Hotel/OccupancyForecast.jsx:61 /hotel/rooms/setup, components/Hotel/Room.jsx:242 /hotel/rooms/setup, components/Hotel/RoomMaintenance.jsx:257 /hotel/rooms/setup, components/Hotel/RoomTariff.jsx:44 /hotel/rooms/setup
GET | /api/hotel/rooms | No direct caller |
GET | /api/hotel/rooms-availability | No direct caller |
PUT | /api/hotel/booking/:id | No direct caller |
PUT | /api/hotel/full-booking/:id | Matched | components/Dashboard/Stayover.jsx:666 /hotel/full-booking/:param, components/Hotel/BookingFlow.jsx:3641 /hotel/full-booking/:param, components/Hotel/EditBooking.jsx:149 /hotel/full-booking/:param
PUT | /api/hotel/check-in/:id | Matched | pages/Dashboard.jsx:1291 /hotel/check-in/:param, components/Dashboard/Stayover.jsx:546 /hotel/check-in/:param, components/Dashboard/Stayover.jsx:878 /hotel/check-in/:param, components/Hotel/AllBooking.jsx:228 /hotel/check-in/:param, components/Hotel/BookingFlow.jsx:3821 /hotel/check-in/:param, components/Hotel/Communication.jsx:595 /hotel/check-in/:param
PUT | /api/hotel/check-out/:id | Matched | pages/Dashboard.jsx:1291 /hotel/check-out/:param, components/Dashboard/Stayover.jsx:546 /hotel/check-out/:param, components/Dashboard/Stayover.jsx:878 /hotel/check-out/:param, components/Hotel/AllBooking.jsx:228 /hotel/check-out/:param, components/Hotel/BookingFlow.jsx:3821 /hotel/check-out/:param, components/Hotel/Communication.jsx:595 /hotel/check-out/:param
PUT | /api/hotel/cancel/:id | Matched | components/Dashboard/Stayover.jsx:911 /hotel/cancel/:param, components/Hotel/AllBooking.jsx:263 /hotel/cancel/:param, components/Hotel/BookingCancelAction.jsx:41 /hotel/cancel/:param, components/Hotel/BookingFlow.jsx:3871 /hotel/cancel/:param, components/Hotel/Guest.jsx:314 /hotel/cancel/:param
PUT | /api/hotel/rooms/category/:id/price | Matched | components/Hotel/Room.jsx:545 /hotel/rooms/category/:param/price
PUT | /api/hotel/rooms/state/:roomNumber | Matched | pages/Dashboard.jsx:1235 /hotel/rooms/state/:param, pages/Dashboard.jsx:1244 /hotel/rooms/state/:param, components/Dashboard/Stayover.jsx:848 /hotel/rooms/state/:param, components/Dashboard/Stayover.jsx:857 /hotel/rooms/state/:param
POST | /api/hotel/rooms/validate-availability | No direct caller |
GET | /api/hotel/full-booking/:id | Matched | pages/Dashboard.jsx:707 /hotel/full-booking/:param, components/Dashboard/Stayover.jsx:663 /hotel/full-booking/:param, components/Hotel/BookingFlow.jsx:2957 /hotel/full-booking/:param, components/Hotel/BookingFlow.jsx:3076 /hotel/full-booking/:param, components/Hotel/BookingFlow.jsx:3123 /hotel/full-booking/:param, components/Hotel/Communication.jsx:135 /hotel/full-booking/:param, components/Hotel/Communication.jsx:524 /hotel/full-booking/:param, components/Hotel/EditBooking.jsx:80 /hotel/full-booking/:param, components/Hotel/FolioView.jsx:300 /hotel/full-booking/:param, components/Hotel/PaymentHistroy.jsx:30 /hotel/full-booking/:param
GET | /api/hotel/booking-history | Matched | pages/AccountsDashboard.jsx:53 /hotel/booking-history, pages/Hotel.jsx:309 /hotel/booking-history, components/Hotel/AllBooking.jsx:213 /hotel/booking-history, components/Hotel/BookingFlow.jsx:2598 /hotel/booking-history, components/Hotel/BookingHistory.jsx:59 /hotel/booking-history
DELETE | /api/hotel/rooms/:roomNumber | Matched | components/Hotel/Room.jsx:513 /hotel/rooms/:param
POST | /api/hotel/rooms | Matched | components/Hotel/Room.jsx:461 /hotel/rooms
POST | /api/hotel/refund/:id | Matched | components/Hotel/AllBooking.jsx:310 /hotel/refund/:param, components/Hotel/BookingFlow.jsx:4032 /hotel/refund/:param
GET | /api/hotel/payment-history/:id | Matched | pages/Hotel.jsx:360 /hotel/payment-history/:param, components/Hotel/BookingFlow.jsx:863 /hotel/payment-history/:param, components/Hotel/BookingFlow.jsx:1294 /hotel/payment-history/:param, components/Hotel/BookingFlow.jsx:2625 /hotel/payment-history/:param, components/Hotel/BookingFlow.jsx:3104 /hotel/payment-history/:param, components/Hotel/PaymentHistroy.jsx:29 /hotel/payment-history/:param
GET | /api/hotel/folio/:bookingId | Matched | components/Hotel/BookingFlow.jsx:1293 /hotel/folio/:param, components/Hotel/BookingFlow.jsx:2688 /hotel/folio/:param, components/Hotel/BookingFlow.jsx:3092 /hotel/folio/:param, components/Hotel/BookingFlow.jsx:4130 /hotel/folio/:param, components/Hotel/FolioView.jsx:301 /hotel/folio/:param
POST | /api/hotel/folio/:bookingId | Matched | components/Hotel/FolioView.jsx:136 /hotel/folio/:param
DELETE | /api/hotel/folio/entry/:entryId | No direct caller |
GET | /api/hotel/folio/:bookingId/totals | Matched | components/Hotel/FolioView.jsx:302 /hotel/folio/:param/totals
GET | /api/hotel/room-blocks | Matched | pages/Hotel.jsx:307 /hotel/room-blocks, components/Hotel/OccupancyForecast.jsx:60 /hotel/room-blocks, components/Hotel/Room.jsx:219 /hotel/room-blocks, components/Hotel/RoomMaintenance.jsx:256 /hotel/room-blocks, components/Housekeeping/Housekeeping.jsx:105 /hotel/room-blocks
POST | /api/hotel/room-blocks | Alias |
PUT | /api/hotel/room-blocks/:id | Alias |
GET | /api/hotel/room-block | Alias |
POST | /api/hotel/room-block | Matched | components/Hotel/RoomMaintenance.jsx:85 /hotel/room-block
PUT | /api/hotel/room-block/:id | Matched | components/Hotel/RoomMaintenance.jsx:285 /hotel/room-block/:param
GET | /api/hotel/guest-profile | Matched | components/Hotel/GuestProfile.jsx:119 /hotel/guest-profile, components/Hotel/GuestProfile.jsx:141 /hotel/guest-profile, components/Hotel/GuestProfile.jsx:176 /hotel/guest-profile, components/Hotel/GuestProfile.jsx:195 /hotel/guest-profile, components/Hotel/GuestProfile.jsx:199 /hotel/guest-profile
GET | /api/hotel/guests | Matched | components/Hotel/GuestProfile.jsx:93 /hotel/guests
GET | /api/hotel/guests/search | No direct caller |
GET | /api/hotel/guest-documents/:bookingId | Matched | components/Hotel/BookingFlow.jsx:1049 /hotel/guest-documents/:param, components/Hotel/Communication.jsx:159 /hotel/guest-documents/:param, components/Hotel/Communication.jsx:530 /hotel/guest-documents/:param
POST | /api/hotel/guest-documents/:bookingId | Matched | components/Hotel/BookingFlow.jsx:1075 /hotel/guest-documents/:param, components/Hotel/Communication.jsx:561 /hotel/guest-documents/:param
DELETE | /api/hotel/guest-documents/:bookingId/:documentId | Matched | components/Hotel/BookingFlow.jsx:1094 /hotel/guest-documents/:param/:param
PUT | /api/hotel/guest/phone/:bookingId | Matched | components/Hotel/AllBooking.jsx:341 /hotel/guest/phone/:param
POST | /api/hotel/invoice/pdf | Matched | components/Hotel/BookingFlow.jsx:4191 /hotel/invoice/pdf
POST | /api/hotel/group-booking | Matched | components/Hotel/GroupBooking.jsx:420 /hotel/group-booking
POST | /api/hotel/notify/:bookingId | No direct caller |
POST | /api/booking/guest | Alias |
POST | /api/booking/other-booking/:id | Alias |
POST | /api/booking/reference/:id | Alias |
POST | /api/booking/company/:id | Alias |
POST | /api/booking/pax/:id | Alias |
POST | /api/booking/room-tariff/:id | Alias |
POST | /api/booking/advance/:id | Alias |
GET | /api/booking/all-bookings | Alias |
GET | /api/booking | No direct caller |
GET | /api/booking/payment-history | No direct caller |
GET | /api/booking/room-tariff | No direct caller |
GET | /api/booking/communication | No direct caller |
GET | /api/booking/booking/:id | No direct caller |
GET | /api/booking/wizard/:id | Alias |
GET | /api/booking/rooms/setup | Alias |
GET | /api/booking/rooms | No direct caller |
GET | /api/booking/rooms-availability | No direct caller |
PUT | /api/booking/booking/:id | No direct caller |
PUT | /api/booking/full-booking/:id | Alias |
PUT | /api/booking/check-in/:id | Alias |
PUT | /api/booking/check-out/:id | Alias |
PUT | /api/booking/cancel/:id | Alias |
PUT | /api/booking/rooms/category/:id/price | Alias |
PUT | /api/booking/rooms/state/:roomNumber | Alias |
POST | /api/booking/rooms/validate-availability | No direct caller |
GET | /api/booking/full-booking/:id | Alias |
GET | /api/booking/booking-history | Alias |
DELETE | /api/booking/rooms/:roomNumber | Alias |
POST | /api/booking/rooms | Alias |
POST | /api/booking/refund/:id | Alias |
GET | /api/booking/payment-history/:id | Alias |
GET | /api/booking/folio/:bookingId | Alias |
POST | /api/booking/folio/:bookingId | Alias |
DELETE | /api/booking/folio/entry/:entryId | No direct caller |
GET | /api/booking/folio/:bookingId/totals | Alias |
GET | /api/booking/room-blocks | Alias |
POST | /api/booking/room-blocks | Alias |
PUT | /api/booking/room-blocks/:id | Alias |
GET | /api/booking/room-block | Alias |
POST | /api/booking/room-block | Alias |
PUT | /api/booking/room-block/:id | Alias |
GET | /api/booking/guest-profile | Alias |
GET | /api/booking/guests | Alias |
GET | /api/booking/guests/search | No direct caller |
GET | /api/booking/guest-documents/:bookingId | Alias |
POST | /api/booking/guest-documents/:bookingId | Alias |
DELETE | /api/booking/guest-documents/:bookingId/:documentId | Alias |
PUT | /api/booking/guest/phone/:bookingId | Alias |
POST | /api/booking/invoice/pdf | Alias |
POST | /api/booking/group-booking | Alias |
POST | /api/booking/notify/:bookingId | No direct caller |
GET | /api/restaurant/tables | Matched | services/restaurantService.js:5 /restaurant/tables
GET | /api/restaurant/waiter-performance | Matched | services/restaurantService.js:191 /restaurant/waiter-performance
GET | /api/restaurant/menu | Matched | pages/Banquet.jsx:786 /restaurant/menu, pages/InventoryMenuItemsPage.jsx:301 /restaurant/menu, pages/InventoryMenuListPage.jsx:107 /restaurant/menu, services/restaurantService.js:25 /restaurant/menu, components/Inventory/InventoryDashboard.jsx:4177 /restaurant/menu, components/Inventory/InventoryDashboard.jsx:4843 /restaurant/menu, components/Restaurant/AddMenuItemPage.jsx:26 /restaurant/menu, components/Restaurant/MenuPage.jsx:138 /restaurant/menu
GET | /api/restaurant/item-action-requests | Matched | services/restaurantService.js:200 /restaurant/item-action-requests
GET | /api/restaurant/order | Matched | services/restaurantService.js:76 /restaurant/order
GET | /api/restaurant/order/:tableNumber | Matched | services/restaurantService.js:56 /restaurant/order/:param
GET | /api/restaurant/order-items/:orderId | Matched | services/restaurantService.js:61 /restaurant/order-items/:param
GET | /api/restaurant | No direct caller |
GET | /api/restaurant/payment | No direct caller |
GET | /api/restaurant/payment-bills | No direct caller |
GET | /api/restaurant/room-items | No direct caller |
GET | /api/restaurant/bill | No direct caller |
GET | /api/restaurant/bills | Matched | pages/AccountsDashboard.jsx:55 /restaurant/bills, services/restaurantService.js:81 /restaurant/bills, components/Restaurant/PaymentBills.jsx:136 /restaurant/bills, components/Restaurant/Roomitem.jsx:166 /restaurant/bills, components/Restaurant/TablePage.jsx:95 /restaurant/bills, pages/reports/SalesReport.jsx:105 /restaurant/bills
GET | /api/restaurant/payment-board | Matched | Context/RestaurantContext.jsx:26 /restaurant/payment-board, services/restaurantService.js:228 /restaurant/payment-board
POST | /api/restaurant/tables | Matched | services/restaurantService.js:10 /restaurant/tables
PUT | /api/restaurant/tables/:id | Matched | services/restaurantService.js:15 /restaurant/tables/:param
DELETE | /api/restaurant/tables/:id | Matched | services/restaurantService.js:20 /restaurant/tables/:param
POST | /api/restaurant/menu | Matched | pages/InventoryMenuItemsPage.jsx:356 /restaurant/menu, services/restaurantService.js:32 /restaurant/menu, components/Inventory/InventoryDashboard.jsx:4838 /restaurant/menu
PUT | /api/restaurant/menu/:id | Matched | pages/InventoryMenuItemsPage.jsx:353 /restaurant/menu/:param, services/restaurantService.js:37 /restaurant/menu/:param, components/Inventory/InventoryDashboard.jsx:4834 /restaurant/menu/:param
DELETE | /api/restaurant/menu/:id | Matched | pages/InventoryMenuItemsPage.jsx:370 /restaurant/menu/:param, services/restaurantService.js:42 /restaurant/menu/:param, components/Inventory/InventoryDashboard.jsx:4897 /restaurant/menu/:param
POST | /api/restaurant/item-action-requests | Matched | services/restaurantService.js:208 /restaurant/item-action-requests
PUT | /api/restaurant/item-action-requests/:id/review | Matched | services/restaurantService.js:213 /restaurant/item-action-requests/:param/review
POST | /api/restaurant/order/add | Matched | services/restaurantService.js:49 /restaurant/order/add
PUT | /api/restaurant/order/:orderId | Matched | services/restaurantService.js:66 /restaurant/order/:param
DELETE | /api/restaurant/order/:orderId | Matched | services/restaurantService.js:71 /restaurant/order/:param
PUT | /api/restaurant/order/:tableNumber/pay | Matched | components/Restaurant/Payment.jsx:1697 /restaurant/order/:param/pay
POST | /api/restaurant/bill | Matched | Context/RestaurantContext.jsx:273 /restaurant/bill, services/restaurantService.js:91 /restaurant/bill, services/restaurantService.js:122 /restaurant/bill
POST | /api/restaurant/bill/:id/charge-to-room | Matched | services/restaurantService.js:107 /restaurant/bill/:param/charge-to-room
POST | /api/restaurant/bill/charge-to-room | Matched | services/restaurantService.js:107 /restaurant/bill/charge-to-room
POST | /api/restaurant/bill/:id/pay | Matched | services/restaurantService.js:98 /restaurant/bill/:param/pay
POST | /api/restaurant/bill/pay | Matched | services/restaurantService.js:98 /restaurant/bill/pay
POST | /api/restaurant/split-bills | Matched | services/restaurantService.js:86 /restaurant/split-bills
POST | /api/restaurant/split-bills/:id/charge-to-room | Matched | services/restaurantService.js:117 /restaurant/split-bills/:param/charge-to-room
POST | /api/restaurant/split-bills/charge-to-room | Matched | services/restaurantService.js:117 /restaurant/split-bills/charge-to-room
GET | /api/restaurant/split-bills | Matched | components/Restaurant/PaymentBills.jsx:110 /restaurant/split-bills
POST | /api/restaurant/invoice/send-whatsapp/:billId | Matched | services/restaurantService.js:218 /restaurant/invoice/send-whatsapp/:param
GET | /api/web/dining/config | Matched | services/websiteDiningService.js:5 /web/dining/config
GET | /api/web/dining/availability | Matched | services/websiteDiningService.js:10 /web/dining/availability
POST | /api/web/dining/reservations | Matched | services/websiteDiningService.js:20 /web/dining/reservations
GET | /api/web/dining/reservations/:code | Matched | services/websiteDiningService.js:25 /web/dining/reservations/:param
PATCH | /api/web/dining/reservations/:code/cancel | Matched | services/websiteDiningService.js:30 /web/dining/reservations/:param/cancel
GET | /api/web/dining/admin/reservations | Matched | services/websiteDiningService.js:35 /web/dining/admin/reservations
PATCH | /api/web/dining/admin/reservations/:id/confirm | Matched | services/websiteDiningService.js:40 /web/dining/admin/reservations/:param/confirm
PATCH | /api/web/dining/admin/reservations/:id/assign-table | Matched | services/websiteDiningService.js:45 /web/dining/admin/reservations/:param/assign-table
PATCH | /api/web/dining/admin/reservations/:id/seat | Matched | services/websiteDiningService.js:50 /web/dining/admin/reservations/:param/seat
PATCH | /api/web/dining/admin/reservations/:id/no-show | Matched | services/websiteDiningService.js:55 /web/dining/admin/reservations/:param/no-show
GET | /api/dining/config | Alias |
GET | /api/dining/availability | Alias |
POST | /api/dining/reservations | Alias |
GET | /api/dining/reservations/:code | Alias |
PATCH | /api/dining/reservations/:code/cancel | Alias |
GET | /api/dining/admin/reservations | Alias |
PATCH | /api/dining/admin/reservations/:id/confirm | Alias |
PATCH | /api/dining/admin/reservations/:id/assign-table | Alias |
PATCH | /api/dining/admin/reservations/:id/seat | Alias |
PATCH | /api/dining/admin/reservations/:id/no-show | Alias |
POST | /api/room-service/rooms | Matched | services/roomService.js:10 /room-service/rooms
GET | /api/room-service/rooms | Matched | services/roomService.js:5 /room-service/rooms
POST | /api/room-service/menu | Matched | services/roomService.js:15 /room-service/menu
GET | /api/room-service/menu | Matched | services/roomService.js:28 /room-service/menu
DELETE | /api/room-service/menu/:id | No direct caller |
POST | /api/room-service/order/add | Matched | services/roomService.js:20 /room-service/order/add
GET | /api/room-service/order/:roomNumber | No direct caller |
PUT | /api/room-service/order/:roomNumber/pay | Matched | components/Restaurant/Roomitem.jsx:96 /room-service/order/:param/pay
GET | /api/room-service/order-items/:orderId | No direct caller |
POST | /api/room-service/bill | Matched | components/Restaurant/Roomitem.jsx:121 /room-service/bill
GET | /api/room-service/bill/:roomNumber | Matched | components/Restaurant/Roomitem.jsx:81 /room-service/bill/:param
PUT | /api/room-service/order/:orderId/status | No direct caller |
POST | /api/roomservice/rooms | Alias |
GET | /api/roomservice/rooms | Alias |
POST | /api/roomservice/menu | Alias |
GET | /api/roomservice/menu | Alias |
DELETE | /api/roomservice/menu/:id | No direct caller |
POST | /api/roomservice/order/add | Alias |
GET | /api/roomservice/order/:roomNumber | No direct caller |
PUT | /api/roomservice/order/:roomNumber/pay | Alias |
GET | /api/roomservice/order-items/:orderId | No direct caller |
POST | /api/roomservice/bill | Alias |
GET | /api/roomservice/bill/:roomNumber | Alias |
PUT | /api/roomservice/order/:orderId/status | No direct caller |
POST | /api/room-service-delivery/assign-waiter | Matched | services/restaurantService.js:133 /room-service-delivery/assign-waiter, components/Restaurant/WaiterAssignmentCard.jsx:71 /room-service-delivery/assign-waiter
GET | /api/room-service-delivery/waiter-queue | Matched | pages/WaiterDeliveryQueue.jsx:34 /room-service-delivery/waiter-queue, services/restaurantService.js:138 /room-service-delivery/waiter-queue
POST | /api/room-service-delivery/mark-delivered/:assignmentId | Matched | services/restaurantService.js:145 /room-service-delivery/mark-delivered/:param, components/Restaurant/WaiterAssignmentCard.jsx:94 /room-service-delivery/mark-delivered/:param
POST | /api/room-service-delivery/cancel | Matched | services/restaurantService.js:150 /room-service-delivery/cancel
GET | /api/room-service-delivery/ready-room-orders | Matched | services/restaurantService.js:155 /room-service-delivery/ready-room-orders
GET | /api/room-service-delivery/cancellation-log/:kitchenOrderId | Matched | services/restaurantService.js:160 /room-service-delivery/cancellation-log/:param
GET | /api/waiter/orders/ready | Matched | hooks/useWaiterOrders.js:32 /waiter/orders/ready
PATCH | /api/waiter/orders/:id/pickup | Matched | hooks/useWaiterOrders.js:111 /waiter/orders/:param/pickup, pages/LiveBoard.jsx:97 /waiter/orders/:param/pickup, components/Restaurant/EditToken.jsx:319 /waiter/orders/:param/pickup
PATCH | /api/waiter/orders/:id/served | Matched | hooks/useWaiterOrders.js:151 /waiter/orders/:param/served, pages/LiveBoard.jsx:110 /waiter/orders/:param/served, components/Restaurant/EditToken.jsx:335 /waiter/orders/:param/served
GET | /api/waiter/live-board | Matched | pages/LiveBoard.jsx:76 /waiter/live-board
POST | /api/waiter/release-lock | Matched | components/Restaurant/Payment.jsx:1635 /waiter/release-lock, components/Restaurant/Payment.jsx:1699 /waiter/release-lock
GET | /api/accounts/dashboard | No direct caller |
GET | /api/accounts | No direct caller |
GET | /api/accounts/transactions | Matched | pages/Accounts.jsx:706 /accounts/transactions, pages/AccountsDashboard.jsx:51 /accounts/transactions, pages/Reports.jsx:304 /accounts/transactions, pages/Reports.jsx:319 /accounts/transactions, pages/Reports.jsx:341 /accounts/transactions, pages/reports/CollectionReport.jsx:79 /accounts/transactions, pages/reports/DaywiseCollection.jsx:70 /accounts/transactions, pages/reports/IncomeExpenditure.jsx:68 /accounts/transactions
GET | /api/accounts/transactions/:id | Matched | pages/Accounts.jsx:659 /accounts/transactions/:param
PUT | /api/accounts/transactions/:id | Matched | pages/Accounts.jsx:1011 /accounts/transactions/:param
DELETE | /api/accounts/transactions/:id | Matched | pages/Accounts.jsx:1059 /accounts/transactions/:param
GET | /api/accounts/summary | Matched | pages/Accounts.jsx:720 /accounts/summary, pages/AccountsDashboard.jsx:42 /accounts/summary, pages/reports/IncomeExpenditure.jsx:70 /accounts/summary
GET | /api/accounts/department-summary | Matched | pages/BankReconciliation.jsx:118 /accounts/department-summary, pages/reports/SalesReport.jsx:107 /accounts/department-summary
GET | /api/accounts/hotel-billing | Matched | pages/Accounts.jsx:755 /accounts/hotel-billing, pages/Accounts.jsx:1103 /accounts/hotel-billing, pages/AccountsCustomerInvoices.jsx:154 /accounts/hotel-billing, pages/Reports.jsx:202 /accounts/hotel-billing, pages/Reports.jsx:338 /accounts/hotel-billing
GET | /api/accounts/restaurant-billing | Matched | pages/Accounts.jsx:766 /accounts/restaurant-billing, pages/Accounts.jsx:1104 /accounts/restaurant-billing, pages/AccountsCustomerInvoices.jsx:164 /accounts/restaurant-billing, pages/Reports.jsx:275 /accounts/restaurant-billing, pages/Reports.jsx:339 /accounts/restaurant-billing
POST | /api/accounts/income | Matched | pages/Accounts.jsx:982 /accounts/income
POST | /api/accounts/expense | Matched | pages/Accounts.jsx:993 /accounts/expense
GET | /api/accounts/extended-summary | Matched | pages/Accounts.jsx:823 /accounts/extended-summary, pages/BankReconciliation.jsx:143 /accounts/extended-summary
GET | /api/accounts/reconciliation/summary | Matched | pages/Accounts.jsx:795 /accounts/reconciliation/summary, pages/BankReconciliation.jsx:80 /accounts/reconciliation/summary, pages/reports/CollectionReport.jsx:80 /accounts/reconciliation/summary
GET | /api/accounts/reconciliation/items | Matched | pages/Accounts.jsx:796 /accounts/reconciliation/items, pages/BankReconciliation.jsx:81 /accounts/reconciliation/items
POST | /api/accounts/reconciliation/match | Matched | pages/BankReconciliation.jsx:225 /accounts/reconciliation/match
POST | /api/accounts/reconciliation/unmatch | Matched | pages/BankReconciliation.jsx:239 /accounts/reconciliation/unmatch
POST | /api/accounts/settle-pending-bill | Matched | pages/CustomerInvoicePage.jsx:233 /accounts/settle-pending-bill
GET | /api/accounts/bank-ledger | Matched | pages/Accounts.jsx:824 /accounts/bank-ledger, pages/BankReconciliation.jsx:107 /accounts/bank-ledger, pages/ReconciliationDataPage.jsx:478 /accounts/bank-ledger, pages/reports/CollectionReport.jsx:81 /accounts/bank-ledger
POST | /api/accounts/bank-ledger | Matched | pages/ReconciliationDataPage.jsx:541 /accounts/bank-ledger
PUT | /api/accounts/bank-ledger/:id | Matched | pages/ReconciliationDataPage.jsx:555 /accounts/bank-ledger/:param
DELETE | /api/accounts/bank-ledger/:id | Matched | pages/ReconciliationDataPage.jsx:569 /accounts/bank-ledger/:param
GET | /api/accounts/petty-cash | Matched | pages/Accounts.jsx:825 /accounts/petty-cash
POST | /api/accounts/petty-cash | Matched | pages/Accounts.jsx:943 /accounts/petty-cash
PUT | /api/accounts/petty-cash/:id | Matched | pages/Accounts.jsx:956 /accounts/petty-cash/:param
DELETE | /api/accounts/petty-cash/:id | Matched | pages/Accounts.jsx:969 /accounts/petty-cash/:param
GET | /api/accounts/gst-returns | Matched | pages/Accounts.jsx:826 /accounts/gst-returns
POST | /api/accounts/gst-returns | Matched | pages/Accounts.jsx:943 /accounts/gst-returns
PUT | /api/accounts/gst-returns/:id | Matched | pages/Accounts.jsx:956 /accounts/gst-returns/:param
DELETE | /api/accounts/gst-returns/:id | Matched | pages/Accounts.jsx:969 /accounts/gst-returns/:param
GET | /api/accounts/vendor-payments | Matched | pages/Accounts.jsx:827 /accounts/vendor-payments
POST | /api/accounts/vendor-payments | Matched | pages/Accounts.jsx:943 /accounts/vendor-payments
PUT | /api/accounts/vendor-payments/:id | Matched | pages/Accounts.jsx:956 /accounts/vendor-payments/:param
DELETE | /api/accounts/vendor-payments/:id | Matched | pages/Accounts.jsx:969 /accounts/vendor-payments/:param
GET | /api/accounts/purchase-orders | Matched | pages/Accounts.jsx:828 /accounts/purchase-orders
POST | /api/accounts/purchase-orders | Matched | pages/Accounts.jsx:943 /accounts/purchase-orders
PUT | /api/accounts/purchase-orders/:id | Matched | pages/Accounts.jsx:956 /accounts/purchase-orders/:param
DELETE | /api/accounts/purchase-orders/:id | Matched | pages/Accounts.jsx:969 /accounts/purchase-orders/:param
GET | /api/accounts/payroll | Matched | pages/Accounts.jsx:829 /accounts/payroll
POST | /api/accounts/payroll | Matched | pages/Accounts.jsx:943 /accounts/payroll
PUT | /api/accounts/payroll/:id | Matched | pages/Accounts.jsx:956 /accounts/payroll/:param
DELETE | /api/accounts/payroll/:id | Matched | pages/Accounts.jsx:969 /accounts/payroll/:param
GET | /api/accounts/profit-centers | Matched | pages/Accounts.jsx:830 /accounts/profit-centers
POST | /api/accounts/profit-centers | Matched | pages/Accounts.jsx:943 /accounts/profit-centers
PUT | /api/accounts/profit-centers/:id | Matched | pages/Accounts.jsx:956 /accounts/profit-centers/:param
DELETE | /api/accounts/profit-centers/:id | Matched | pages/Accounts.jsx:969 /accounts/profit-centers/:param
GET | /api/accounts/payment-settings | Matched | pages/Accounts.jsx:831 /accounts/payment-settings, pages/CustomerInvoicePage.jsx:88 /accounts/payment-settings
GET | /api/accounts/payment-settings/:id | No direct caller |
POST | /api/accounts/payment-settings | Matched | pages/Accounts.jsx:1652 /accounts/payment-settings
PUT | /api/accounts/payment-settings/:id | Matched | pages/Accounts.jsx:1654 /accounts/payment-settings/:param
DELETE | /api/accounts/payment-settings/:id | Matched | pages/Accounts.jsx:1671 /accounts/payment-settings/:param
GET | /api/accounts/payment-history | Matched | pages/Accounts.jsx:832 /accounts/payment-history, pages/Accounts.jsx:1102 /accounts/payment-history, pages/reports/CollectionReport.jsx:78 /accounts/payment-history, pages/reports/DaywiseCollection.jsx:69 /accounts/payment-history, pages/reports/IncomeExpenditure.jsx:69 /accounts/payment-history
GET | /api/banquet/config | No direct caller |
PUT | /api/banquet/config | Matched | pages/Banquet.jsx:902 /banquet/config
GET | /api/banquet | Matched | pages/Accounts.jsx:777 /banquet, pages/AccountsCustomerInvoices.jsx:174 /banquet, pages/AccountsDashboard.jsx:54 /banquet, pages/Banquet.jsx:759 /banquet, pages/Banquet.jsx:1698 /banquet, pages/Banquet.jsx:1763 /banquet, pages/ManagerDashboard.jsx:39 /banquet, pages/Reports.jsx:251 /banquet, pages/Reports.jsx:340 /banquet, pages/reports/SalesReport.jsx:106 /banquet
GET | /api/banquet/halls | No direct caller |
GET | /api/banquet/bookings | No direct caller |
POST | /api/banquet | Matched | pages/Banquet.jsx:1357 /banquet
PUT | /api/banquet/:id | Matched | pages/Banquet.jsx:1322 /banquet/:param
PUT | /api/banquet/:id/cancel | Matched | pages/Banquet.jsx:1326 /banquet/:param/cancel, pages/Banquet.jsx:1409 /banquet/:param/cancel
PUT | /api/banquet/:id/refund | Matched | pages/Banquet.jsx:1467 /banquet/:param/refund
DELETE | /api/banquet/:id | Matched | pages/Banquet.jsx:1520 /banquet/:param
PUT | /api/banquet/:id/complete | Matched | pages/Banquet.jsx:1388 /banquet/:param/complete
PUT | /api/banquet/:id/bill | Matched | pages/Banquet.jsx:1542 /banquet/:param/bill
POST | /api/banquet/halls | Matched | pages/Banquet.jsx:1696 /banquet/halls
PUT | /api/banquet/halls/:id | Matched | pages/Banquet.jsx:1694 /banquet/halls/:param
DELETE | /api/banquet/halls/:id | Matched | pages/Banquet.jsx:1762 /banquet/halls/:param
POST | /api/banquet/invoice/send-whatsapp/:bookingId | Matched | components/Banquet/BanquetWhatsAppModal.jsx:117 /banquet/invoice/send-whatsapp/:param
GET | /api/attendance/me | Matched | pages/MyAttendance.jsx:58 /attendance/me, pages/StaffDashboard.jsx:65 /attendance/me
GET | /api/attendance/me/salary | Matched | pages/MyAttendance.jsx:77 /attendance/me/salary
GET | /api/attendance/employees | Matched | pages/Attendance.jsx:56 /attendance/employees
GET | /api/attendance/report | Matched | pages/Reports.jsx:420 /attendance/report
GET | /api/attendance/payroll | No direct caller |
GET | /api/attendance | Matched | pages/Attendance.jsx:70 /attendance, pages/ManagerDashboard.jsx:40 /attendance
POST | /api/attendance | Matched | pages/Attendance.jsx:290 /attendance, pages/Attendance.jsx:318 /attendance, pages/Attendance.jsx:335 /attendance
POST | /api/attendance/mark | No direct caller |
POST | /api/attendance/mark-own | Matched | pages/MyAttendance.jsx:107 /attendance/mark-own
POST | /api/attendance/mark-holiday | Matched | pages/Attendance.jsx:108 /attendance/mark-holiday
GET | /api/attendance/holidays | Matched | pages/Attendance.jsx:89 /attendance/holidays
DELETE | /api/attendance/holidays/:date | Matched | pages/Attendance.jsx:132 /attendance/holidays/:param
PUT | /api/attendance/:id | No direct caller |
PATCH | /api/attendance/:id | No direct caller |
DELETE | /api/attendance/:id | No direct caller |
GET | /api/zk/machines | Matched | pages/ZkAttendance.jsx:70 /zk/machines
POST | /api/zk/machines | Matched | pages/ZkAttendance.jsx:181 /zk/machines
PUT | /api/zk/machines/:id | Matched | pages/ZkAttendance.jsx:178 /zk/machines/:param
DELETE | /api/zk/machines/:id | Matched | pages/ZkAttendance.jsx:195 /zk/machines/:param
POST | /api/zk/machines/:id/test-connection | Matched | pages/ZkAttendance.jsx:227 /zk/machines/:param/test-connection
POST | /api/zk/machines/:id/verify-time | Matched | pages/ZkAttendance.jsx:208 /zk/machines/:param/verify-time
POST | /api/zk/machines/:id/set-time | Matched | pages/ZkAttendance.jsx:244 /zk/machines/:param/set-time
POST | /api/zk/machines/:id/device-users | Matched | pages/ZkAttendance.jsx:313 /zk/machines/:param/device-users, pages/ZkAttendance.jsx:334 /zk/machines/:param/device-users
POST | /api/zk/machines/:id/sync | Matched | pages/ZkAttendance.jsx:263 /zk/machines/:param/sync
GET | /api/zk/machines/:id/pulls | Matched | pages/ZkAttendance.jsx:298 /zk/machines/:param/pulls
GET | /api/zk/badge-map | Matched | pages/ZkAttendance.jsx:81 /zk/badge-map
POST | /api/zk/badge-map | Matched | pages/ZkAttendance.jsx:106 /zk/badge-map, pages/ZkAttendance.jsx:374 /zk/badge-map
DELETE | /api/zk/badge-map/:deviceUserId | Matched | pages/ZkAttendance.jsx:119 /zk/badge-map/:param
GET | /api/reports | No direct caller |
GET | /api/reports/summary | Matched | pages/Reports.jsx:580 /reports/summary
GET | /api/reports/data | No direct caller |
GET | /api/report/daywise | No direct caller |
GET | /api/report/items | No direct caller |
GET | /api/reports-suite/mis | Matched | pages/reports/ReportsSuite.jsx:270 /reports-suite/mis, pages/reports/ReportsSuite.jsx:296 /reports-suite/mis, pages/reports/ReportsSuite.jsx:334 /reports-suite/mis, pages/reports/ReportsSuite.jsx:375 /reports-suite/mis
GET | /api/reports-suite/invoice-register | Matched | pages/reports/ReportsSuite.jsx:270 /reports-suite/invoice-register, pages/reports/ReportsSuite.jsx:296 /reports-suite/invoice-register, pages/reports/ReportsSuite.jsx:334 /reports-suite/invoice-register, pages/reports/ReportsSuite.jsx:375 /reports-suite/invoice-register
GET | /api/reports-suite/service-wise | Matched | pages/reports/ReportsSuite.jsx:270 /reports-suite/service-wise, pages/reports/ReportsSuite.jsx:296 /reports-suite/service-wise, pages/reports/ReportsSuite.jsx:334 /reports-suite/service-wise, pages/reports/ReportsSuite.jsx:375 /reports-suite/service-wise
GET | /api/reports-suite/room-occupancy | Matched | pages/reports/ReportsSuite.jsx:270 /reports-suite/room-occupancy, pages/reports/ReportsSuite.jsx:296 /reports-suite/room-occupancy, pages/reports/ReportsSuite.jsx:334 /reports-suite/room-occupancy, pages/reports/ReportsSuite.jsx:375 /reports-suite/room-occupancy
GET | /api/reports-suite/rooms-all | Matched | pages/reports/ReportsSuite.jsx:270 /reports-suite/rooms-all, pages/reports/ReportsSuite.jsx:296 /reports-suite/rooms-all, pages/reports/ReportsSuite.jsx:334 /reports-suite/rooms-all, pages/reports/ReportsSuite.jsx:375 /reports-suite/rooms-all
GET | /api/reports-suite/rooms-checkin | Matched | pages/reports/ReportsSuite.jsx:270 /reports-suite/rooms-checkin, pages/reports/ReportsSuite.jsx:296 /reports-suite/rooms-checkin, pages/reports/ReportsSuite.jsx:334 /reports-suite/rooms-checkin, pages/reports/ReportsSuite.jsx:375 /reports-suite/rooms-checkin
GET | /api/reports-suite/rooms-checkout | Matched | pages/reports/ReportsSuite.jsx:270 /reports-suite/rooms-checkout, pages/reports/ReportsSuite.jsx:296 /reports-suite/rooms-checkout, pages/reports/ReportsSuite.jsx:334 /reports-suite/rooms-checkout, pages/reports/ReportsSuite.jsx:375 /reports-suite/rooms-checkout
GET | /api/reports-suite/company-ledger | Matched | pages/reports/ReportsSuite.jsx:270 /reports-suite/company-ledger, pages/reports/ReportsSuite.jsx:296 /reports-suite/company-ledger, pages/reports/ReportsSuite.jsx:334 /reports-suite/company-ledger, pages/reports/ReportsSuite.jsx:375 /reports-suite/company-ledger
GET | /api/reports-suite/room-history | Matched | pages/reports/ReportsSuite.jsx:270 /reports-suite/room-history, pages/reports/ReportsSuite.jsx:296 /reports-suite/room-history, pages/reports/ReportsSuite.jsx:334 /reports-suite/room-history, pages/reports/ReportsSuite.jsx:375 /reports-suite/room-history
GET | /api/reports-suite/room-performance | Matched | pages/reports/ReportsSuite.jsx:270 /reports-suite/room-performance, pages/reports/ReportsSuite.jsx:296 /reports-suite/room-performance, pages/reports/ReportsSuite.jsx:334 /reports-suite/room-performance, pages/reports/ReportsSuite.jsx:375 /reports-suite/room-performance
GET | /api/reports-suite/guest-list-police | Matched | pages/reports/ReportsSuite.jsx:270 /reports-suite/guest-list-police, pages/reports/ReportsSuite.jsx:296 /reports-suite/guest-list-police, pages/reports/ReportsSuite.jsx:334 /reports-suite/guest-list-police, pages/reports/ReportsSuite.jsx:375 /reports-suite/guest-list-police
GET | /api/reports-suite/housekeeping-history | Matched | pages/reports/ReportsSuite.jsx:270 /reports-suite/housekeeping-history, pages/reports/ReportsSuite.jsx:296 /reports-suite/housekeeping-history, pages/reports/ReportsSuite.jsx:334 /reports-suite/housekeeping-history, pages/reports/ReportsSuite.jsx:375 /reports-suite/housekeeping-history
GET | /api/reports-suite/maintenance-history | Matched | pages/reports/ReportsSuite.jsx:270 /reports-suite/maintenance-history, pages/reports/ReportsSuite.jsx:296 /reports-suite/maintenance-history, pages/reports/ReportsSuite.jsx:334 /reports-suite/maintenance-history, pages/reports/ReportsSuite.jsx:375 /reports-suite/maintenance-history
GET | /api/reports-suite/general-ledger | Matched | pages/reports/ReportsSuite.jsx:270 /reports-suite/general-ledger, pages/reports/ReportsSuite.jsx:296 /reports-suite/general-ledger, pages/reports/ReportsSuite.jsx:334 /reports-suite/general-ledger, pages/reports/ReportsSuite.jsx:375 /reports-suite/general-ledger
GET | /api/reports-suite/cashbook-summary | Matched | pages/reports/ReportsSuite.jsx:270 /reports-suite/cashbook-summary, pages/reports/ReportsSuite.jsx:296 /reports-suite/cashbook-summary, pages/reports/ReportsSuite.jsx:334 /reports-suite/cashbook-summary, pages/reports/ReportsSuite.jsx:375 /reports-suite/cashbook-summary
GET | /api/reports-suite/night-audit | Matched | pages/reports/ReportsSuite.jsx:270 /reports-suite/night-audit, pages/reports/ReportsSuite.jsx:296 /reports-suite/night-audit, pages/reports/ReportsSuite.jsx:334 /reports-suite/night-audit, pages/reports/ReportsSuite.jsx:375 /reports-suite/night-audit
GET | /api/reports-suite/cash-summary | Matched | pages/reports/ReportsSuite.jsx:270 /reports-suite/cash-summary, pages/reports/ReportsSuite.jsx:296 /reports-suite/cash-summary, pages/reports/ReportsSuite.jsx:334 /reports-suite/cash-summary, pages/reports/ReportsSuite.jsx:375 /reports-suite/cash-summary
GET | /api/reports-suite/refund-collection | Matched | pages/reports/ReportsSuite.jsx:270 /reports-suite/refund-collection, pages/reports/ReportsSuite.jsx:296 /reports-suite/refund-collection, pages/reports/ReportsSuite.jsx:334 /reports-suite/refund-collection, pages/reports/ReportsSuite.jsx:375 /reports-suite/refund-collection
GET | /api/reports-suite/stock-summary | Matched | pages/reports/ReportsSuite.jsx:270 /reports-suite/stock-summary, pages/reports/ReportsSuite.jsx:296 /reports-suite/stock-summary, pages/reports/ReportsSuite.jsx:334 /reports-suite/stock-summary, pages/reports/ReportsSuite.jsx:375 /reports-suite/stock-summary
GET | /api/reports-suite/collection-report | Matched | pages/reports/ReportsSuite.jsx:270 /reports-suite/collection-report, pages/reports/ReportsSuite.jsx:296 /reports-suite/collection-report, pages/reports/ReportsSuite.jsx:334 /reports-suite/collection-report, pages/reports/ReportsSuite.jsx:375 /reports-suite/collection-report
GET | /api/reports-suite/item-wise | Matched | pages/reports/ReportsSuite.jsx:270 /reports-suite/item-wise, pages/reports/ReportsSuite.jsx:296 /reports-suite/item-wise, pages/reports/ReportsSuite.jsx:334 /reports-suite/item-wise, pages/reports/ReportsSuite.jsx:375 /reports-suite/item-wise
GET | /api/reports-suite/invoice-group-wise | Matched | pages/reports/ReportsSuite.jsx:270 /reports-suite/invoice-group-wise, pages/reports/ReportsSuite.jsx:296 /reports-suite/invoice-group-wise, pages/reports/ReportsSuite.jsx:334 /reports-suite/invoice-group-wise, pages/reports/ReportsSuite.jsx:375 /reports-suite/invoice-group-wise
GET | /api/reports-suite/sales-by-guest | Matched | pages/reports/ReportsSuite.jsx:270 /reports-suite/sales-by-guest, pages/reports/ReportsSuite.jsx:296 /reports-suite/sales-by-guest, pages/reports/ReportsSuite.jsx:334 /reports-suite/sales-by-guest, pages/reports/ReportsSuite.jsx:375 /reports-suite/sales-by-guest
GET | /api/reports-suite/sales-by-order-type | Matched | pages/reports/ReportsSuite.jsx:270 /reports-suite/sales-by-order-type, pages/reports/ReportsSuite.jsx:296 /reports-suite/sales-by-order-type, pages/reports/ReportsSuite.jsx:334 /reports-suite/sales-by-order-type, pages/reports/ReportsSuite.jsx:375 /reports-suite/sales-by-order-type
GET | /api/reports-suite/due-list | Matched | pages/reports/ReportsSuite.jsx:270 /reports-suite/due-list, pages/reports/ReportsSuite.jsx:296 /reports-suite/due-list, pages/reports/ReportsSuite.jsx:334 /reports-suite/due-list, pages/reports/ReportsSuite.jsx:375 /reports-suite/due-list
GET | /api/reports-suite/table-wise | Matched | pages/reports/ReportsSuite.jsx:270 /reports-suite/table-wise, pages/reports/ReportsSuite.jsx:296 /reports-suite/table-wise, pages/reports/ReportsSuite.jsx:334 /reports-suite/table-wise, pages/reports/ReportsSuite.jsx:375 /reports-suite/table-wise
GET | /api/reports-suite/nc-sales | Matched | pages/reports/ReportsSuite.jsx:270 /reports-suite/nc-sales, pages/reports/ReportsSuite.jsx:296 /reports-suite/nc-sales, pages/reports/ReportsSuite.jsx:334 /reports-suite/nc-sales, pages/reports/ReportsSuite.jsx:375 /reports-suite/nc-sales
GET | /api/reports-suite/parcel-sales | Matched | pages/reports/ReportsSuite.jsx:270 /reports-suite/parcel-sales, pages/reports/ReportsSuite.jsx:296 /reports-suite/parcel-sales, pages/reports/ReportsSuite.jsx:334 /reports-suite/parcel-sales, pages/reports/ReportsSuite.jsx:375 /reports-suite/parcel-sales
GET | /api/reports-suite/void-kot-history | Matched | pages/reports/ReportsSuite.jsx:270 /reports-suite/void-kot-history, pages/reports/ReportsSuite.jsx:296 /reports-suite/void-kot-history, pages/reports/ReportsSuite.jsx:334 /reports-suite/void-kot-history, pages/reports/ReportsSuite.jsx:375 /reports-suite/void-kot-history
GET | /api/reports-suite/refund-item-summary | Matched | pages/reports/ReportsSuite.jsx:270 /reports-suite/refund-item-summary, pages/reports/ReportsSuite.jsx:296 /reports-suite/refund-item-summary, pages/reports/ReportsSuite.jsx:334 /reports-suite/refund-item-summary, pages/reports/ReportsSuite.jsx:375 /reports-suite/refund-item-summary
GET | /api/reports-suite/pax | Matched | pages/reports/ReportsSuite.jsx:270 /reports-suite/pax, pages/reports/ReportsSuite.jsx:296 /reports-suite/pax, pages/reports/ReportsSuite.jsx:334 /reports-suite/pax, pages/reports/ReportsSuite.jsx:375 /reports-suite/pax
GET | /api/reports-suite/day-end-summary | Matched | pages/reports/ReportsSuite.jsx:270 /reports-suite/day-end-summary, pages/reports/ReportsSuite.jsx:296 /reports-suite/day-end-summary, pages/reports/ReportsSuite.jsx:334 /reports-suite/day-end-summary, pages/reports/ReportsSuite.jsx:375 /reports-suite/day-end-summary
GET | /api/reports-suite/feedback-analytics | Matched | pages/reports/ReportsSuite.jsx:270 /reports-suite/feedback-analytics, pages/reports/ReportsSuite.jsx:296 /reports-suite/feedback-analytics, pages/reports/ReportsSuite.jsx:334 /reports-suite/feedback-analytics, pages/reports/ReportsSuite.jsx:375 /reports-suite/feedback-analytics
GET | /api/assignments/stats | Matched | pages/Assignments.jsx:290 /assignments/stats
GET | /api/assignments | Matched | pages/AccountsDashboard.jsx:56 /assignments, pages/assignmentnotification.jsx:192 /assignments, pages/Assignments.jsx:278 /assignments, pages/HousekeepingDashboard.jsx:103 /assignments, pages/StaffDashboard.jsx:66 /assignments, components/Assignments/Assignments.jsx:47 /assignments
POST | /api/assignments | Matched | pages/Assignments.jsx:399 /assignments, components/Assignments/Assignments.jsx:66 /assignments
PUT | /api/assignments/:id | Matched | pages/Assignments.jsx:388 /assignments/:param, components/Assignments/Assignments.jsx:76 /assignments/:param
PATCH | /api/assignments/:id/status | Matched | pages/assignmentnotification.jsx:233 /assignments/:param/status, pages/Assignments.jsx:437 /assignments/:param/status
DELETE | /api/assignments/:id | Matched | pages/Assignments.jsx:454 /assignments/:param, components/Assignments/Assignments.jsx:84 /assignments/:param
GET | /api/dashboard | No direct caller |
GET | /api/dashboard/metrics | Matched | pages/AccountsDashboard.jsx:50 /dashboard/metrics, pages/Dashboard.jsx:192 /dashboard/metrics, pages/ManagerDashboard.jsx:36 /dashboard/metrics
GET | /api/dashboard/charts | Matched | components/Dashboard/Charts/FoodSalesChart.jsx:17 /dashboard/charts, components/Dashboard/Charts/MonthlyRevenueChart.jsx:39 /dashboard/charts, components/Dashboard/Charts/RoomOccupancyChart.jsx:21 /dashboard/charts
POST | /api/token/create | Matched | components/Restaurant/MenuPage.jsx:378 /token/create, components/Restaurant/TokenPage.jsx:54 /token/create
GET | /api/token/table/:table | Matched | components/Restaurant/EditToken.jsx:166 /token/table/:param, components/Restaurant/EditToken.jsx:211 /token/table/:param, components/Restaurant/MenuPage.jsx:372 /token/table/:param, components/Restaurant/Roomitem.jsx:285 /token/table/:param, components/Restaurant/TokenItempage.jsx:20 /token/table/:param, components/Restaurant/TokenPage.jsx:25 /token/table/:param
POST | /api/token/item | Matched | components/Restaurant/MenuPage.jsx:383 /token/item
GET | /api/token/items/:tokenId | Matched | components/Restaurant/EditToken.jsx:176 /token/items/:param, components/Restaurant/Payment.jsx:1035 /token/items/:param, components/Restaurant/Payment.jsx:1478 /token/items/:param, components/Restaurant/Roomitem.jsx:293 /token/items/:param, components/Restaurant/TokenItempage.jsx:28 /token/items/:param, components/Restaurant/TokenPage.jsx:36 /token/items/:param
PUT | /api/token/item | Matched | services/restaurantService.js:234 /token/item, components/Restaurant/EditToken.jsx:297 /token/item
DELETE | /api/token/item/:id | Matched | services/restaurantService.js:239 /token/item/:param, components/Restaurant/EditToken.jsx:273 /token/item/:param
PUT | /api/token/close/:table | Matched | components/Restaurant/Payment.jsx:1698 /token/close/:param
POST | /api/payment | Matched | pages/PaymentDesk.jsx:105 /payment
GET | /api/payment | Matched | pages/PaymentDesk.jsx:63 /payment
GET | /api/payment/methods | Matched | pages/PaymentDesk.jsx:51 /payment/methods
POST | /api/invoices/create | Matched | pages/Accounts.jsx:1587 /invoices/create, components/Accounts/forms/InvoiceForm.jsx:150 /invoices/create
GET | /api/invoices/all | Matched | pages/Accounts.jsx:744 /invoices/all, pages/AccountsCustomerInvoices.jsx:144 /invoices/all, pages/reports/SalesReport.jsx:104 /invoices/all
GET | /api/invoices/by-booking/:bookingId | Alias |
PUT | /api/invoices/update/:id | Matched | components/Accounts/forms/InvoiceForm.jsx:147 /invoices/update/:param
PATCH | /api/invoices/payment-status/:id | No direct caller |
GET | /api/invoices/:customerId/pdf | No direct caller |
GET | /api/invoices/:customerId | Alias |
POST | /api/invoice/create | Alias |
GET | /api/invoice/all | Alias |
GET | /api/invoice/by-booking/:bookingId | Matched | components/Hotel/BookingFlow.jsx:1259 /invoice/by-booking/:param, components/Hotel/BookingFlow.jsx:2470 /invoice/by-booking/:param, components/Hotel/BookingFlow.jsx:4085 /invoice/by-booking/:param
PUT | /api/invoice/update/:id | Alias |
PATCH | /api/invoice/payment-status/:id | No direct caller |
GET | /api/invoice/:customerId/pdf | No direct caller |
GET | /api/invoice/:customerId | Matched | pages/CustomerInvoicePage.jsx:68 /invoice/:param, pages/CustomerInvoicePage.jsx:156 /invoice/:param, components/Hotel/BookingFlow.jsx:1264 /invoice/:param, components/Hotel/BookingFlow.jsx:2477 /invoice/:param, components/Hotel/BookingFlow.jsx:4092 /invoice/:param
POST | /api/kitchen/order | Matched | services/restaurantService.js:127 /kitchen/order
GET | /api/kitchen | No direct caller |
GET | /api/kitchen/orders | Matched | services/restaurantService.js:165 /kitchen/orders, components/Restaurant/EditToken.jsx:212 /kitchen/orders
PUT | /api/kitchen/orders/:id | Matched | services/restaurantService.js:170 /kitchen/orders/:param
PUT | /api/kitchen/orders/:id/save | Matched | services/restaurantService.js:185 /kitchen/orders/:param/save
PUT | /api/kitchen/orders/:id/cancel | Matched | services/restaurantService.js:175 /kitchen/orders/:param/cancel
DELETE | /api/kitchen/orders/:id | Matched | services/restaurantService.js:180 /kitchen/orders/:param
GET | /api/chef | No direct caller |
GET | /api/chef/orders | Matched | services/chefService.js:5 /chef/orders
PUT | /api/chef/orders/:id/status | Matched | services/chefService.js:10 /chef/orders/:param/status
PUT | /api/chef/orders/:id/cancel | No direct caller |
PUT | /api/chef/orders/:id/save | No direct caller |
DELETE | /api/chef/orders/:id | No direct caller |
GET | /api/chef/notifications | Matched | services/chefService.js:15 /chef/notifications
POST | /api/chef/notifications/:id/read | Matched | services/chefService.js:20 /chef/notifications/:param/read
POST | /api/chef/notifications/mark-all-read | Matched | services/chefService.js:25 /chef/notifications/mark-all-read
POST | /api/chef/notifications | Matched | services/chefService.js:30 /chef/notifications
DELETE | /api/chef/notifications/:id | Matched | services/chefService.js:35 /chef/notifications/:param
GET | /api/notifications | Matched | components/Dashboard/NotificationBell.jsx:42 /notifications
POST | /api/notifications/:id/read | Matched | components/Dashboard/NotificationBell.jsx:75 /notifications/:param/read
POST | /api/notifications/mark-all-read | Matched | components/Dashboard/NotificationBell.jsx:89 /notifications/mark-all-read
POST | /api/notifications | Matched | components/Dashboard/NotificationBell.jsx:106 /notifications
DELETE | /api/notifications/:id | No direct caller |
GET | /api/notification | Alias |
POST | /api/notification/:id/read | Alias |
POST | /api/notification/mark-all-read | Alias |
POST | /api/notification | Alias |
DELETE | /api/notification/:id | No direct caller |
GET | /api/inventory | Matched | pages/InventoryHubPage.jsx:52 /inventory, pages/InventoryItemsPage.jsx:228 /inventory, pages/ManagerDashboard.jsx:38 /inventory, services/chefService.js:61 /inventory, components/Inventory/InventoryDashboard.jsx:4176 /inventory, components/Inventory/InventoryDashboard.jsx:4261 /inventory
GET | /api/inventory/items | No direct caller |
GET | /api/inventory/vendors | No direct caller |
GET | /api/inventory/menu-list | No direct caller |
GET | /api/inventory/menu-items | No direct caller |
GET | /api/inventory/reports | No direct caller |
GET | /api/inventory/alerts/low-stock | Matched | pages/InventoryReportsPage.jsx:115 /inventory/alerts/low-stock
GET | /api/inventory/alerts/expiring | Matched | pages/InventoryReportsPage.jsx:115 /inventory/alerts/expiring
GET | /api/inventory/waste | Matched | components/Inventory/InventoryDashboard.jsx:4178 /inventory/waste, components/Inventory/InventoryDashboard.jsx:4266 /inventory/waste
POST | /api/inventory/waste | Matched | components/Inventory/InventoryDashboard.jsx:4682 /inventory/waste, components/Inventory/InventoryFlow.jsx:1498 /inventory/waste
PUT | /api/inventory/waste/:id | Matched | components/Inventory/InventoryDashboard.jsx:4680 /inventory/waste/:param
DELETE | /api/inventory/waste/:id | Matched | components/Inventory/InventoryDashboard.jsx:4759 /inventory/waste/:param
GET | /api/inventory/purchase-orders | Matched | pages/InventoryHubPage.jsx:56 /inventory/purchase-orders, pages/InventoryPurchasesPage.jsx:137 /inventory/purchase-orders, components/Inventory/InventoryDashboard.jsx:4179 /inventory/purchase-orders, components/Inventory/InventoryDashboard.jsx:4274 /inventory/purchase-orders
GET | /api/inventory/purchase-orders/:id | Matched | pages/InventoryPurchasesPage.jsx:455 /inventory/purchase-orders/:param
POST | /api/inventory/purchase-orders | Matched | pages/InventoryPurchasesPage.jsx:178 /inventory/purchase-orders, components/Inventory/InventoryDashboard.jsx:4675 /inventory/purchase-orders, components/Inventory/InventoryFlow.jsx:1434 /inventory/purchase-orders
PUT | /api/inventory/purchase-orders/:id | Matched | pages/InventoryPurchasesPage.jsx:175 /inventory/purchase-orders/:param, components/Inventory/InventoryDashboard.jsx:4673 /inventory/purchase-orders/:param
DELETE | /api/inventory/purchase-orders/:id | Matched | components/Inventory/InventoryDashboard.jsx:4756 /inventory/purchase-orders/:param
GET | /api/inventory/vendor-inwards | Matched | components/Inventory/InventoryDashboard.jsx:4182 /inventory/vendor-inwards, components/Inventory/InventoryDashboard.jsx:4300 /inventory/vendor-inwards
POST | /api/inventory/vendor-inwards | Matched | components/Inventory/InventoryDashboard.jsx:2909 /inventory/vendor-inwards, components/Inventory/InventoryFlow.jsx:1452 /inventory/vendor-inwards
PUT | /api/inventory/vendor-inwards/:id | Matched | components/Inventory/InventoryDashboard.jsx:2907 /inventory/vendor-inwards/:param
DELETE | /api/inventory/vendor-inwards/:id | Matched | components/Inventory/InventoryDashboard.jsx:3203 /inventory/vendor-inwards/:param
GET | /api/inventory/vendor-payments | Matched | components/Inventory/InventoryDashboard.jsx:4183 /inventory/vendor-payments, components/Inventory/InventoryDashboard.jsx:4306 /inventory/vendor-payments
POST | /api/inventory/vendor-payments | Matched | components/Inventory/InventoryDashboard.jsx:2939 /inventory/vendor-payments
PUT | /api/inventory/vendor-payments/:id | Matched | components/Inventory/InventoryDashboard.jsx:2937 /inventory/vendor-payments/:param
DELETE | /api/inventory/vendor-payments/:id | Matched | components/Inventory/InventoryDashboard.jsx:3312 /inventory/vendor-payments/:param
GET | /api/inventory/stock-ledger | Matched | pages/InventoryReportsPage.jsx:115 /inventory/stock-ledger, components/Inventory/InventoryDashboard.jsx:4184 /inventory/stock-ledger, components/Inventory/InventoryDashboard.jsx:4312 /inventory/stock-ledger
GET | /api/inventory/reports/stock-flow | Matched | components/Inventory/InventoryDashboard.jsx:4185 /inventory/reports/stock-flow, components/Inventory/InventoryDashboard.jsx:4321 /inventory/reports/stock-flow
GET | /api/inventory/vendor-insights | Matched | pages/InventoryReportsPage.jsx:115 /inventory/vendor-insights, components/Inventory/InventoryDashboard.jsx:4187 /inventory/vendor-insights, components/Inventory/InventoryDashboard.jsx:4295 /inventory/vendor-insights
POST | /api/inventory/audit | Matched | components/Inventory/InventoryDashboard.jsx:4794 /inventory/audit, components/Inventory/InventoryFlow.jsx:1485 /inventory/audit
GET | /api/inventory/audit/report | Matched | components/Inventory/InventoryDashboard.jsx:4181 /inventory/audit/report, components/Inventory/InventoryDashboard.jsx:4290 /inventory/audit/report
GET | /api/inventory/transfers | Matched | components/Inventory/InventoryDashboard.jsx:4180 /inventory/transfers, components/Inventory/InventoryDashboard.jsx:4282 /inventory/transfers
POST | /api/inventory/transfers | Matched | components/Inventory/InventoryDashboard.jsx:4689 /inventory/transfers, components/Inventory/InventoryFlow.jsx:1476 /inventory/transfers
PUT | /api/inventory/transfers/:id | Matched | components/Inventory/InventoryDashboard.jsx:4687 /inventory/transfers/:param
DELETE | /api/inventory/transfers/:id | Matched | components/Inventory/InventoryDashboard.jsx:4762 /inventory/transfers/:param
GET | /api/inventory/chef-issues | Matched | pages/AdminChefIssuesPage.jsx:31 /inventory/chef-issues, services/chefService.js:46 /inventory/chef-issues
POST | /api/inventory/chef-issues | Matched | services/chefService.js:51 /inventory/chef-issues
PUT | /api/inventory/chef-issues/:id/return | Matched | services/chefService.js:56 /inventory/chef-issues/:param/return
GET | /api/inventory/chef-issues/:id | No direct caller |
GET | /api/inventory/setup/categories | Matched | components/Inventory/InventoryFlow.jsx:1380 /inventory/setup/categories
GET | /api/inventory/setup/vendors | Matched | components/Inventory/InventoryFlow.jsx:1381 /inventory/setup/vendors
GET | /api/inventory/setup/stores | Matched | components/Inventory/InventoryFlow.jsx:1382 /inventory/setup/stores
GET | /api/inventory/stats | Matched | components/Inventory/InventoryFlow.jsx:1402 /inventory/stats
GET | /api/inventory/purchases | Matched | components/Inventory/InventoryFlow.jsx:547 /inventory/purchases
GET | /api/inventory/stock | Matched | components/Inventory/InventoryFlow.jsx:678 /inventory/stock
GET | /api/inventory/reports/vendor-spend | Matched | components/Inventory/InventoryFlow.jsx:851 /inventory/reports/vendor-spend, components/Inventory/InventoryFlow.jsx:851 /inventory/reports/vendor-spend
GET | /api/inventory/reports/stock-value | Matched | components/Inventory/InventoryFlow.jsx:851 /inventory/reports/stock-value
GET | /api/inventory/reports/expiry-batches | Matched | components/Inventory/InventoryFlow.jsx:851 /inventory/reports/expiry-batches
GET | /api/inventory/reports/consumption | Matched | components/Inventory/InventoryFlow.jsx:851 /inventory/reports/consumption
GET | /api/inventory/reports/audit-trail | Matched | components/Inventory/InventoryFlow.jsx:851 /inventory/reports/audit-trail
POST | /api/inventory/purchases | No direct caller |
POST | /api/inventory/stock | Matched | pages/InventoryItemsPage.jsx:321 /inventory/stock
POST | /api/inventory/stock-action | No direct caller |
GET | /api/inventory/:id | Matched | pages/InventoryItemsPage.jsx:302 /inventory/:param
POST | /api/inventory | Matched | pages/InventoryItemsPage.jsx:280 /inventory, components/Inventory/InventoryDashboard.jsx:4922 /inventory
PUT | /api/inventory/:id | Matched | pages/InventoryItemsPage.jsx:277 /inventory/:param, components/Inventory/InventoryDashboard.jsx:4920 /inventory/:param
DELETE | /api/inventory/:id | Matched | components/Inventory/InventoryDashboard.jsx:4939 /inventory/:param
GET | /api/inventory-masters/sections | Matched | services/inventoryMastersService.js:5 /inventory-masters/sections
GET | /api/inventory-masters/:sectionKey | Matched | pages/InventoryHubPage.jsx:53 /inventory-masters/vendors, pages/InventoryHubPage.jsx:54 /inventory-masters/menu-categories, pages/InventoryHubPage.jsx:55 /inventory-masters/units, pages/InventoryItemsPage.jsx:240 /inventory-masters/stock-categories, pages/InventoryItemsPage.jsx:241 /inventory-masters/units, pages/InventoryItemsPage.jsx:242 /inventory-masters/locations, pages/InventoryMenuItemsPage.jsx:308 /inventory-masters/menu-categories, services/inventoryMastersService.js:14 /inventory-masters/:param
GET | /api/inventory-masters/:sectionKey/:id | Matched | services/inventoryMastersService.js:19 /inventory-masters/:param/:param
POST | /api/inventory-masters/:sectionKey | Matched | services/inventoryMastersService.js:24 /inventory-masters/:param
PUT | /api/inventory-masters/:sectionKey/:id | Matched | services/inventoryMastersService.js:29 /inventory-masters/:param/:param
DELETE | /api/inventory-masters/:sectionKey/:id | Matched | services/inventoryMastersService.js:34 /inventory-masters/:param/:param
GET | /api/menu-recipes/menu-items | Matched | services/menuRecipeService.js:4 /menu-recipes/menu-items
GET | /api/menu-recipes/inventory-items | Matched | services/menuRecipeService.js:9 /menu-recipes/inventory-items
GET | /api/menu-recipes/recipes | Matched | services/menuRecipeService.js:14 /menu-recipes/recipes
GET | /api/menu-recipes/menu/:menuItemId | Matched | services/menuRecipeService.js:19 /menu-recipes/menu/:param
POST | /api/menu-recipes/menu/:menuItemId | Matched | services/menuRecipeService.js:24 /menu-recipes/menu/:param
PUT | /api/menu-recipes/recipes/:recipeRowId | Matched | services/menuRecipeService.js:29 /menu-recipes/recipes/:param
DELETE | /api/menu-recipes/recipes/:recipeRowId | Matched | services/menuRecipeService.js:34 /menu-recipes/recipes/:param
POST | /api/menu-recipes/preview-consumption | Matched | services/menuRecipeService.js:39 /menu-recipes/preview-consumption
POST | /api/menu-recipes/apply-consumption | Matched | services/menuRecipeService.js:44 /menu-recipes/apply-consumption
GET | /api/menu-recipes/consumption-log | Matched | services/menuRecipeService.js:49 /menu-recipes/consumption-log, components/Inventory/InventoryDashboard.jsx:4186 /menu-recipes/consumption-log
GET | /api/audit-logs | Matched | pages/AuditLogs.jsx:35 /audit-logs, pages/reports/AuditReport.jsx:188 /audit-logs
GET | /api/settings | Matched | pages/SalaryManagement.jsx:120 /settings, pages/Settings.jsx:37 /settings
PUT | /api/settings | Matched | pages/SalaryManagement.jsx:158 /settings, pages/Settings.jsx:54 /settings
POST | /api/settings/test-connection | Matched | pages/Settings.jsx:72 /settings/test-connection
GET | /api/backups/settings | Matched | pages/BackupSettings.jsx:31 /backups/settings
PUT | /api/backups/settings | Matched | pages/BackupSettings.jsx:49 /backups/settings
POST | /api/backups/run | Matched | pages/BackupSettings.jsx:64 /backups/run
GET | /api/backups/list | Matched | pages/BackupSettings.jsx:31 /backups/list
POST | /api/backups/restore | Matched | pages/BackupSettings.jsx:80 /backups/restore
GET | /api/housekeeping | Matched | pages/Assignments.jsx:302 /housekeeping, pages/Dashboard.jsx:193 /housekeeping, pages/Kitchen.jsx:127 /housekeeping, pages/ReceptionDashboard.jsx:43 /housekeeping, pages/Reports.jsx:289 /housekeeping, services/housekeepingService.js:5 /housekeeping, components/Dashboard/Stayover.jsx:153 /housekeeping, components/Housekeeping/Housekeeping.jsx:103 /housekeeping, components/Restaurant/PaymentBills.jsx:137 /housekeeping, components/Restaurant/Roomitem.jsx:144 /housekeeping
GET | /api/housekeeping/logs | Matched | services/housekeepingService.js:10 /housekeeping/logs, components/Housekeeping/Housekeeping.jsx:135 /housekeeping/logs
GET | /api/housekeeping/notifications | Matched | pages/Dashboard.jsx:291 /housekeeping/notifications, pages/housekeepernotification.jsx:71 /housekeeping/notifications, pages/HousekeepingDashboard.jsx:102 /housekeeping/notifications, components/Dashboard/Stayover.jsx:136 /housekeeping/notifications, components/Dashboard/Stayover.jsx:251 /housekeeping/notifications, components/Housekeeping/Housekeeping.jsx:104 /housekeeping/notifications
POST | /api/housekeeping | Matched | services/housekeepingService.js:19 /housekeeping, components/Restaurant/Roomitem.jsx:360 /housekeeping
PUT | /api/housekeeping/:id | Matched | services/housekeepingService.js:24 /housekeeping/:param
PUT | /api/housekeeping/status/:id | Matched | pages/Dashboard.jsx:310 /housekeeping/status/:param, pages/Dashboard.jsx:1165 /housekeeping/status/:param, pages/Dashboard.jsx:1293 /housekeeping/status/:param, services/housekeepingService.js:29 /housekeeping/status/:param, components/Dashboard/Stayover.jsx:278 /housekeeping/status/:param, components/Dashboard/Stayover.jsx:531 /housekeeping/status/:param, components/Dashboard/Stayover.jsx:549 /housekeeping/status/:param, components/Dashboard/Stayover.jsx:722 /housekeeping/status/:param, components/Dashboard/Stayover.jsx:786 /housekeeping/status/:param, components/Dashboard/Stayover.jsx:884 /housekeeping/status/:param, components/Hotel/BookingFlow.jsx:3751 /housekeeping/status/:param, components/Housekeeping/CheckoutReportModal.jsx:24 /housekeeping/status/:param
PUT | /api/housekeeping/assignee/:id | Matched | pages/Dashboard.jsx:1164 /housekeeping/assignee/:param, services/housekeepingService.js:34 /housekeeping/assignee/:param, components/Dashboard/Stayover.jsx:721 /housekeeping/assignee/:param
DELETE | /api/housekeeping/:id | Matched | services/housekeepingService.js:39 /housekeeping/:param
GET | /api/housekeeping/parameters | Matched | components/Housekeeping/HousekeepingParameters.jsx:40 /housekeeping/parameters
POST | /api/housekeeping/parameters | Matched | components/Housekeeping/HousekeepingParameters.jsx:75 /housekeeping/parameters
POST | /api/housekeeping/message | Matched | pages/Dashboard.jsx:1174 /housekeeping/message, components/Dashboard/Stayover.jsx:731 /housekeeping/message, components/Hotel/BookingFlow.jsx:3763 /housekeeping/message, components/Housekeeping/Housekeeping.jsx:260 /housekeeping/message, components/Housekeeping/Housekeeping.jsx:285 /housekeeping/message
PUT | /api/housekeeping/notifications/:id/complete | Matched | pages/Dashboard.jsx:319 /housekeeping/notifications/:param/complete, pages/housekeepernotification.jsx:118 /housekeeping/notifications/:param/complete, components/Dashboard/Stayover.jsx:287 /housekeeping/notifications/:param/complete, components/Dashboard/Stayover.jsx:799 /housekeeping/notifications/:param/complete
GET | /api/housekeeping/amenities | Matched | components/Housekeeping/AmenitiesConsumptionModal.jsx:39 /housekeeping/amenities
POST | /api/housekeeping/amenities | Matched | components/Housekeeping/AmenitiesConsumptionModal.jsx:61 /housekeeping/amenities
DELETE | /api/housekeeping/amenities/:id | Matched | components/Housekeeping/AmenitiesConsumptionModal.jsx:83 /housekeeping/amenities/:param
GET | /api/housekeeping/inspections | Matched | components/Housekeeping/InspectionChecklistModal.jsx:51 /housekeeping/inspections
POST | /api/housekeeping/inspections | Matched | components/Housekeeping/InspectionChecklistModal.jsx:81 /housekeeping/inspections
GET | /api/housekeeping/inspections/:id | No direct caller |
GET | /api/housekeeping/lost-found | Matched | components/Housekeeping/LostFoundModal.jsx:47 /housekeeping/lost-found
POST | /api/housekeeping/lost-found | Matched | components/Housekeeping/LostFoundModal.jsx:83 /housekeeping/lost-found
PUT | /api/housekeeping/lost-found/:id | Matched | components/Housekeeping/LostFoundModal.jsx:68 /housekeeping/lost-found/:param
DELETE | /api/housekeeping/lost-found/:id | No direct caller |
GET | /api/housekeeping/roster | Matched | components/Housekeeping/ShiftRosterModal.jsx:39 /housekeeping/roster
POST | /api/housekeeping/roster | Matched | components/Housekeeping/ShiftRosterModal.jsx:73 /housekeeping/roster
GET | /api/housekeeping/costing | Matched | components/Housekeeping/RoomCostingModal.jsx:41 /housekeeping/costing
POST | /api/housekeeping/costing | Matched | components/Housekeeping/RoomCostingModal.jsx:84 /housekeeping/costing
GET | /api/housekeeping/checkout-report | Matched | components/Housekeeping/CheckoutReportModal.jsx:14 /housekeeping/checkout-report
GET | /api/housekeeping/completed-cleaning | Matched | services/housekeepingService.js:44 /housekeeping/completed-cleaning
POST | /api/housekeeping/completed-cleaning | Matched | services/housekeepingService.js:49 /housekeeping/completed-cleaning
GET | /api/salary/employees | No direct caller |
GET | /api/salary/me | Matched | pages/StaffDashboard.jsx:27 /salary/me
GET | /api/salary/me/attendance | Matched | pages/StaffDashboard.jsx:28 /salary/me/attendance
POST | /api/salary/:userId | Matched | pages/SalaryManagement.jsx:301 /salary/:param
GET | /api/salary | Matched | pages/SalaryManagement.jsx:247 /salary
GET | /api/salary/:userId | No direct caller |
POST | /api/salary/:userId/recalculate | Matched | pages/SalaryManagement.jsx:282 /salary/:param/recalculate
GET | /api/employees/departments | Matched | pages/Employees.jsx:82 /employees/departments
GET | /api/employees/designations | Matched | pages/Employees.jsx:83 /employees/designations
GET | /api/employees/stats | Matched | pages/Employees.jsx:84 /employees/stats
GET | /api/employees/attendance/employees | No direct caller |
GET | /api/employees/employees | No direct caller |
GET | /api/employees | Matched | pages/Employees.jsx:81 /employees, pages/Payroll.jsx:65 /employees, pages/ZkAttendance.jsx:90 /employees
POST | /api/employees | Matched | pages/Employees.jsx:113 /employees/
GET | /api/employees/:id | Matched | pages/Employees.jsx:137 /employees/:param
PUT | /api/employees/:id | No direct caller |
PATCH | /api/employees/:id | Matched | pages/Employees.jsx:174 /employees/:param
DELETE | /api/employees/:id | No direct caller |
GET | /api/employee/departments | Alias |
GET | /api/employee/designations | Alias |
GET | /api/employee/stats | Alias |
GET | /api/employee/attendance/employees | No direct caller |
GET | /api/employee/employees | No direct caller |
GET | /api/employee | Alias |
POST | /api/employee | Alias |
GET | /api/employee/:id | Alias |
PUT | /api/employee/:id | No direct caller |
PATCH | /api/employee/:id | Alias |
DELETE | /api/employee/:id | No direct caller |
GET | /api/roles/permissions | Matched | pages/Payroll.jsx:759 /roles/permissions
GET | /api/roles | Matched | pages/Employees.jsx:85 /roles, pages/Payroll.jsx:66 /roles, pages/Payroll.jsx:96 /roles
POST | /api/roles | Matched | pages/Payroll.jsx:667 /roles
GET | /api/roles/:id | No direct caller |
PATCH | /api/roles/:id | Matched | pages/Payroll.jsx:655 /roles/:param
PUT | /api/roles/:id | No direct caller |
DELETE | /api/roles/:id | No direct caller |
GET | /api/roles/:id/permissions | Matched | pages/Payroll.jsx:759 /roles/:param/permissions
PUT | /api/roles/:id/permissions | Matched | pages/Payroll.jsx:778 /roles/:param/permissions
GET | /api/payroll/payments | Matched | pages/Payroll.jsx:64 /payroll/payments, pages/Payroll.jsx:130 /payroll/payments, pages/Payroll.jsx:172 /payroll/payments
POST | /api/payroll/payments | Matched | pages/Payroll.jsx:121 /payroll/payments
GET | /api/payroll/payments/:id | Matched | pages/Payroll.jsx:144 /payroll/payments/:param
PATCH | /api/payroll/payments/:id | Matched | pages/Payroll.jsx:159 /payroll/payments/:param
POST | /api/payroll/payments/:id/mark-paid | Matched | pages/Payroll.jsx:171 /payroll/payments/:param/mark-paid
GET | /api/payroll/estimate/:employeeId | Matched | pages/Payroll.jsx:187 /payroll/estimate/:param
POST | /api/print/queue | Matched | services/printService.js:5 /print/queue
POST | /api/print/reprint | Matched | services/printService.js:14 /print/reprint
GET | /api/print/history | Matched | services/printService.js:23 /print/history
GET | /api/print/status | Matched | services/printService.js:28 /print/status
GET | /api/print/queue | Matched | services/printService.js:35 /print/queue
DELETE | /api/print/queue/:jobId | Matched | services/printService.js:40 /print/queue/:param
GET | /api/print/types | Matched | services/printService.js:45 /print/types
POST | /api/print/test | Matched | services/printService.js:50 /print/test
GET | /api/health | No direct caller |
