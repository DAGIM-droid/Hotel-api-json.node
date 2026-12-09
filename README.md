# Hotel Reservation and Billing System — API (vanilla Node.js, no Express)

Plain Node.js (no framework) REST-style API using the built-in `http` module
and `mysql2`. Built the same way as the other Node.js APIs in this course —
no PHP anywhere in this project.

## Setup

1. **Install Node.js** (v18 or newer) from https://nodejs.org if you don't have it.
2. **Start MySQL only** from the XAMPP Control Panel.
3. **Import the database:** phpMyAdmin → Import → `database.sql` → Go. Creates `hotel_db`, all 6 tables, and seeds room types + rooms.
4. **Install dependencies:** `npm install`
5. **Create the admin account:** `npm run seed-admin` (prints `admin` / `Admin@12345`)
6. **Start the server:** `npm start`
7. **Test it:** `http://localhost:3000/api/rooms`

## Authentication

Bearer token, same pattern as every other project in this set. Login returns a `token` — send it back as `Authorization: Bearer <token>`.

## Endpoints

### Authentication & Account — `/api/auth`
| Method | URL | Purpose |
|---|---|---|
| POST | `auth?action=register` | Create a guest account |
| POST | `auth?action=login` | Authenticate guest/admin, returns a token |
| POST | `auth?action=logout` | Log out |
| GET | `auth?action=profile` | View authenticated user's profile |
| PUT | `auth?action=change-password` | Change password |

### Room Types — `/api/room-types`
| Method | URL | Purpose |
|---|---|---|
| GET | `room-types` | List room types and nightly rates |
| POST | `room-types` | Add room type — admin only |

No edit/delete for room types, matching the requirements doc.

### Rooms — `/api/rooms`
| Method | URL | Purpose |
|---|---|---|
| GET | `rooms` | List rooms. See availability search below. |
| GET | `rooms?id=1` | View room details |
| POST | `rooms` | Add room — admin only |
| PUT | `rooms?id=1` | Edit room (including marking maintenance) — admin only |

**Availability search:**
```
rooms
rooms?room_type=Deluxe
rooms?check_in=2026-10-01&check_out=2026-10-05
rooms?room_type=Deluxe&check_in=2026-10-01&check_out=2026-10-05&page=1&limit=10
```
Without `check_in`/`check_out`, every room is listed regardless of status. With both dates, only rooms that are **not** under maintenance and have **no** overlapping `booked` or `checked_in` reservation for that date range are returned.

**How the overlap check works, in case it's useful for your front end's own logic:** two date ranges overlap when `existing.check_in < requested.check_out AND existing.check_out > requested.check_in`. A reservation ending the same day a new one begins does **not** count as an overlap — same-day turnover is allowed, same as any real hotel.

### Reservations — `/api/reservations`
| Method | URL | Purpose |
|---|---|---|
| GET | `reservations` | Your own reservations if you're a guest; every reservation if you're an admin |
| GET | `reservations?id=1` | One reservation's details — yours, or any if you're an admin |
| POST | `reservations` | Body: `{ room_id, check_in, check_out }`. Makes a reservation. |
| PUT | `reservations?id=1&action=cancel` | Cancel your own reservation — only while still `booked` |
| PUT | `reservations?id=1&action=check-in` | Admin only — `booked` → `checked_in` |
| PUT | `reservations?id=1&action=check-out` | Admin only — `checked_in` → `checked_out` |

`total_amount` is computed automatically at booking time as nights × the room type's `price_per_night` — your front end doesn't send it. Booking fails with 409 if the room isn't actually available for those dates (someone may have booked it since you last checked), 400 if the room is under maintenance or the dates are invalid.

### Payments — `/api/payments` (always needs `reservation_id`)
| Method | URL | Purpose |
|---|---|---|
| GET | `payments?reservation_id=1` | View payments for a reservation — the reservation's own guest, or an admin |
| POST | `payments?reservation_id=1` | Record a payment — admin only. Body: `{ amount, payment_method }` (`payment_method` is one of `cash`, `card`, `mobile_money`) |

### Guests — Admin — `/api/users`
| Method | URL | Purpose |
|---|---|---|
| GET | `users` | List guests — admin only |
| GET | `users?id=1` | View guest details — admin only |
| PUT | `users?id=1&action=suspend` | Suspend guest — admin only |
| PUT | `users?id=1&action=activate` | Activate guest — admin only |

The admin account is never listed here, and can't be viewed, suspended, or reactivated through this endpoint — so the only admin can never be locked out.

**A gap closed from the original requirements doc:** the endpoint plan there only listed viewing guests, not suspending them — but business rule 6 says a suspended guest must be blocked from guest operations, and there was no way to ever actually suspend one. The suspend/activate endpoints above were added so that rule has a real mechanism, the same way every other project in this course's set already has it.

### Statistics — Admin — `/api/statistics`
| Method | URL | Purpose |
|---|---|---|
| GET | `statistics` | Returns `{ total_guests, total_rooms, total_reservations, total_revenue }` — revenue is summed from every recorded payment. |

## Trying the API

- **`requests.http`** — ready-made requests for the VS Code **REST Client** extension. Install the extension, open the file, and click **Send Request** above any request. Run the login request(s) near the top first: every later request reuses their tokens automatically. Requests marked `expect: 4xx` are examples that are *supposed* to be refused (they show what a 401, 403, 404, or 409 looks like).
- **`npm run smoke-test`** — an instructor check. With the server running, it exercises every endpoint and the main business rules and prints PASS or FAIL for each. It creates its own test data, so run it against a freshly imported database; to reset afterwards, re-import `database.sql` and run `npm run seed-admin` again.

### Data formats

- Prices, totals, and counts are JSON **numbers** (`240`, `15.99`), never strings.
- Dates are plain `"YYYY-MM-DD"` strings and date-times are `"YYYY-MM-DD HH:MM:SS"` strings, exactly as stored — no timezone conversion, so a date never shifts by a day. Times are `"HH:MM:SS"`.
- Every error is `{ "error": "message" }` with an appropriate status code (400 invalid input, 401 not logged in, 403 not allowed, 404 not found, 409 conflict).

## Validation implemented

| Area | Validation |
|---|---|
| Registration | Required username/email/password; unique username and email; valid email format; password ≥ 8 characters |
| Login | Required credentials; rejects invalid credentials; rejects suspended accounts |
| Reservation | Authenticated guest; room must exist and not be under maintenance; check_out after check_in; no overlapping active reservation for the room/dates |
| Payment | Reservation must exist; amount must be a positive number; payment_method must be one of the three allowed values |
| Administration | Every admin endpoint checks authentication, account status, and admin role before proceeding |

## Project structure
```
hotel-api-node/
├── package.json
├── server.js
├── seed_admin.js
├── database.sql
├── README.md
└── api/
    ├── db.js
    ├── cors.js
    ├── helpers.js
    ├── auth.js
    ├── room-types.js
    ├── rooms.js
    ├── reservations.js
    ├── payments.js
    ├── users.js
    └── statistics.js
```
