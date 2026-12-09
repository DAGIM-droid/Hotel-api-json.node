// Vanilla Node.js server — no Express. Built-in http + url modules only.

const http = require("http");
const url = require("url");
const { applyCors } = require("./api/cors");
const { handleAuth } = require("./api/auth");
const { handleRoomTypes } = require("./api/room-types");
const { handleRooms } = require("./api/rooms");
const { handleReservations } = require("./api/reservations");
const { handlePayments } = require("./api/payments");
const { handleUsers } = require("./api/users");
const { handleStatistics } = require("./api/statistics");

const PORT = 3000;

const server = http.createServer(async (req, res) => {
  if (applyCors(req, res)) return;

  const parsedUrl = url.parse(req.url, true);
  const pathname = parsedUrl.pathname;
  const query = parsedUrl.query;

  try {
    if (pathname === "/api/auth") {
      await handleAuth(req, res, query);
    } else if (pathname === "/api/room-types") {
      await handleRoomTypes(req, res);
    } else if (pathname === "/api/rooms") {
      await handleRooms(req, res, query);
    } else if (pathname === "/api/reservations") {
      await handleReservations(req, res, query);
    } else if (pathname === "/api/payments") {
      await handlePayments(req, res, query);
    } else if (pathname === "/api/users") {
      await handleUsers(req, res, query);
    } else if (pathname === "/api/statistics") {
      await handleStatistics(req, res);
    } else {
      res.writeHead(404, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "Not found" }));
    }
  } catch (err) {
    console.error(err);
    if (!res.headersSent) {
      res.writeHead(500, { "Content-Type": "application/json" });
    }
    res.end(JSON.stringify({ error: "Server error: " + err.message }));
  }
});

server.listen(PORT, () => {
  console.log(`Hotel Reservation API running at http://localhost:${PORT}`);
  console.log(`Try it: http://localhost:${PORT}/api/rooms`);
});
