
import dns from "node:dns";

// Google DNS configure
dns.setServers([
  "8.8.8.8",
  "8.8.4.4"
]);

import "dotenv/config";

import express from "express";
import cors from "cors";

import http from "http";
import { Server } from "socket.io";

import connectDB from "./config/db.js";

import authRoutes from "./routes/authRoutes.js";
import studyRoutes from "./routes/studyRoutes.js";
import studySessionRoutes from "./routes/studySessionRoutes.js";
import analyticsRoutes from "./routes/analyticsRoutes.js";
import dashboardRoutes from "./routes/dashboardRoutes.js";
import quizRoutes from "./routes/quizRoutes.js";
import resourceRoutes from "./routes/resourceRoutes.js";
import resumeRoutes from "./routes/resumeRoutes.js";
import placementRoutes from "./routes/placementRoutes.js";
import interviewRoutes from "./routes/interviewRoutes.js";
import settingsRoutes from "./routes/settingsRoutes.js";
import chatRoutes from "./routes/chatRoutes.js";

// Environment variable check
console.log(
  "Gemini API Key Loaded:",
  Boolean(process.env.GEMINI_API_KEY)
);

const app = express();

const server = http.createServer(app);

// Allowed frontend URLs
const allowedOrigins = [
  "http://localhost:5173",
  "https://ai-campus-copilot-mernstack.vercel.app"
];

// CORS configuration
app.use(cors({
  origin: function (origin, callback) {

    // Requests without origin (e.g. Postman)
    if (!origin) {
      return callback(null, true);
    }

    if (allowedOrigins.includes(origin)) {
      return callback(null, true);
    }

    return callback(new Error("Not allowed by CORS"));
  },
  methods: [
    "GET",
    "POST",
    "PUT",
    "PATCH",
    "DELETE",
    "OPTIONS"
  ],
  credentials: true
}));

app.use(express.json());

// Socket.IO setup
const io = new Server(server, {
  cors: {
    origin: allowedOrigins,
    methods: ["GET", "POST"],
    credentials: true
  }
});

// Message ID ke against sender ki Socket ID
const messageOwners = new Map();

// API Routes
app.use("/api/auth", authRoutes);
app.use("/api/study", studyRoutes);
app.use("/api/study-sessions", studySessionRoutes);
app.use("/api/analytics", analyticsRoutes);
app.use("/api/dashboard", dashboardRoutes);
app.use("/api/quizzes", quizRoutes);
app.use("/api/resources", resourceRoutes);
app.use("/api/resume", resumeRoutes);
app.use("/api/placement", placementRoutes);
app.use("/api/interviews", interviewRoutes);
app.use("/api/settings", settingsRoutes);
app.use("/api/chat", chatRoutes);

// Study testing
app.get("/test-study", (req, res) => {
  res.json({
    success: true,
    message: "Study route testing successful"
  });
});

// Analytics testing
app.get("/test-analytics", (req, res) => {
  res.json({
    success: true,
    message: "Analytics route testing successful"
  });
});

// Backend testing
app.get("/", (req, res) => {
  res.send("AI Campus Copilot Backend Running Successfully");
});

// Student ko room se remove karna
function leaveRoom(socket) {
  const roomId = socket.data.roomId;

  if (!roomId) return;

  socket.to(roomId).emit("user-left", {
    socketId: socket.id
  });

  socket.leave(roomId);

  socket.data.roomId = null;
}

// Socket connection
io.on("connection", (socket) => {

  console.log("Socket connected:", socket.id);

  // Room join
  socket.on("join-room", ({ roomId, userName }) => {

    if (!roomId || typeof roomId !== "string") return;

    if (socket.data.roomId) {
      leaveRoom(socket);
    }

    const room = io.sockets.adapter.rooms.get(roomId);
    const roomSize = room ? room.size : 0;

    // Maximum 5 students
    if (roomSize >= 5) {
      socket.emit("room-full");
      return;
    }

    socket.join(roomId);

    socket.data.roomId = roomId;
    socket.data.userName = userName || "Student";

    // Existing students ki list
    const roomUsers = Array.from(
      io.sockets.adapter.rooms.get(roomId) || []
    )
      .filter((id) => id !== socket.id)
      .map((id) => ({
        socketId: id,
        userName:
          io.sockets.sockets.get(id)?.data.userName || "Student"
      }));

    socket.emit("room-users", roomUsers);

    socket.to(roomId).emit("user-joined", {
      socketId: socket.id,
      userName: socket.data.userName
    });

    console.log(`${socket.data.userName} joined room ${roomId}`);
  });

  // WebRTC offer
  socket.on("webrtc-offer", ({ targetId, offer }) => {
    if (!targetId || !offer) return;

    io.to(targetId).emit("webrtc-offer", {
      senderId: socket.id,
      offer
    });
  });

  // WebRTC answer
  socket.on("webrtc-answer", ({ targetId, answer }) => {
    if (!targetId || !answer) return;

    io.to(targetId).emit("webrtc-answer", {
      senderId: socket.id,
      answer
    });
  });

  // ICE candidate
  socket.on("ice-candidate", ({ targetId, candidate }) => {
    if (!targetId || !candidate) return;

    io.to(targetId).emit("ice-candidate", {
      senderId: socket.id,
      candidate
    });
  });

  // Meeting chat message
  socket.on("send-message", (data) => {

    const { roomId, message } = data || {};

    if (
      !roomId ||
      roomId !== socket.data.roomId ||
      typeof message !== "string" ||
      !message.trim()
    ) {
      return;
    }

    const messageId = `${Date.now()}-${socket.id}`;

    messageOwners.set(messageId, socket.id);

    io.to(roomId).emit("receive-message", {
      id: messageId,
      senderId: socket.id,
      userName: socket.data.userName || "Student",
      message: message.trim(),
      time: new Date().toLocaleTimeString()
    });
  });

  // Delete message for me
  socket.on("delete-for-me", (data) => {

    const { messageId } = data || {};

    if (!messageId) return;

    socket.emit("message-deleted-for-me", {
      messageId
    });
  });

  // Delete message for everyone
  socket.on("delete-for-everyone", (data) => {

    const { roomId, messageId } = data || {};

    if (
      !roomId ||
      roomId !== socket.data.roomId ||
      !messageId
    ) {
      return;
    }

    if (messageOwners.get(messageId) !== socket.id) {
      return;
    }

    io.to(roomId).emit("message-deleted-for-everyone", {
      messageId
    });

    messageOwners.delete(messageId);
  });

  // Leave room
  socket.on("leave-room", () => {
    leaveRoom(socket);
  });

  // Disconnecting
  socket.on("disconnecting", () => {
    leaveRoom(socket);
  });

  socket.on("disconnect", () => {
    console.log("Socket disconnected:", socket.id);
  });

});

// MongoDB connection
connectDB();

// Server start
const PORT = process.env.PORT || 5000;

server.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});
