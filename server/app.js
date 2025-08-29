const express = require("express");
const http = require("http");
const cors = require("cors");
const mongoose = require("mongoose");
const Document = require("./models/Doc");
const { kv } = require("@vercel/kv");
require("dotenv").config();

const app = express();
const server = http.createServer(app);

// ✅ CORS config (for REST APIs)
app.use(
  cors({
    origin: [process.env.CLIENT_URL, "http://localhost:5173"],
    methods: ["GET", "POST"],
    credentials: true,
  })
);

app.get("/", (_, res) => {
  res.send("<h1>CollaboWrite server</h1>");
});

// ✅ Socket.io setup
const io = require("socket.io")(server, {
  cors: {
    origin: [process.env.CLIENT_URL, "http://localhost:5173"],
    methods: ["GET", "POST"],
    credentials: true,
  },
});

// --------- Functions ----------
const getDocumentData = async (document_id) => {
  const value = await kv.get(document_id);
  if (value && value !== " ") {
    console.log("found from redis", value);
    return value;
  } else {
    console.log("finding in db");
    const document = await Document.findById(document_id);
    if (document) {
      await kv.set(document_id, document.data, { ex: 2000, nx: true });
      return document.data;
    } else {
      const newDoc = await Document.create({
        _id: document_id,
        data: "",
        code: "",
      });
      return newDoc.data;
    }
  }
};

const getCodeDocument = async (document_id) => {
  const value = await kv.get(`${document_id}_code`);
  if (value && value !== " ") {
    console.log("found from redis", value);
    return value;
  } else {
    console.log("finding in db");
    const document = await Document.findById(document_id);
    if (document) {
      await kv.set(`${document_id}_code`, document.code, { ex: 2000, nx: true });
      return document.code;
    } else {
      const newDoc = await Document.create({
        _id: document_id,
        code: "",
        data: "",
      });
      return newDoc.code;
    }
  }
};

// --------- Single Socket.io connection ----------
io.on("connection", (socket) => {
  console.log("connected to socket:", socket.id);

  // 📝 Text Document
  socket.on("get_document", async (document_id) => {
    let documentData = await getDocumentData(document_id);
    socket.join(document_id);
    socket.emit("load_document", documentData);

    socket.on("send_changes", (delta) => {
      socket.broadcast.to(document_id).emit("receive_changes", delta);
    });

    socket.on("save_document", async (data) => {
      console.log("saving text data");
      await Document.findByIdAndUpdate(document_id, { data });
      await kv.set(document_id, data, { ex: 2000, nx: true });
    });
  });

  // 💻 Code Document
  socket.on("get_code_document", async (document_id) => {
    let codeData = await getCodeDocument(document_id);
    socket.join(document_id);
    socket.emit("load_code_document", codeData);

    socket.on("send_code_changes", (delta) => {
      socket.broadcast.to(document_id).emit("receive_code_changes", delta);
    });

    socket.on("save_code_document", async (code) => {
      console.log("saving code data");
      await Document.findByIdAndUpdate(document_id, { code });
      await kv.set(`${document_id}_code`, code, { ex: 2000, nx: true });
    });
  });
});

// --------- Start Server ----------
const start = async () => {
  try {
    await mongoose.connect(process.env.MONGO_DB_URI);
    console.log("Database connected!");
  } catch (err) {
    console.log(err);
  }

  const port = process.env.PORT || 3000;
  server.listen(port, () => {
    console.log(`Server is running on port ${port}`);
  });
};

start();
