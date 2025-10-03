import "dotenv/config";
import express from "express";
import http from "http";
import cors from "cors";
import { Server } from "socket.io";
import { newMatch, isActionLegal, applyAction, projectFor } from "./core/core.js";

const PORT = Number(process.env.PORT || 3001);
const CORS_ORIGINS = (process.env.CORS_ORIGINS || "http://localhost:8080").split(",");

const app = express();
app.use(cors({ origin: CORS_ORIGINS, credentials: true }));
app.use(express.json());

app.get("/v1/health", (_req, res) => res.json({ ok: true }));

const server = http.createServer(app);
const io = new Server(server, {
    path: "/ws",
    cors: { origin: CORS_ORIGINS }
});

// Una única partida/sala para prototipo
let match = newMatch();
const NS = io.of("/arena");

NS.on("connection", (socket) => {
    // Asigna P1 o P2 según cuántos hay en la sala "m1"
    const room = "m1";
    const count = getCount(NS, room);
    const role = count === 0 ? "P1" : "P2";

    socket.join(room);
    socket.data.player = role;

    // Estado inicial para el que entra
    socket.emit("state_update", projectFor(match, role));

    // Acciones del jugador
    socket.on("player_action", (action, ack) => {
        const by = socket.data.player;
        if (!isActionLegal(match, action, by)) return ack?.({ ok: false, error: "illegal" });

        match = applyAction(match, action);

        // Enviar vista a ambos
        NS.to(room).emit("state_update", {
            P1: projectFor(match, "P1"),
            P2: projectFor(match, "P2")
        });

        ack?.({ ok: true });
    });

    socket.on("disconnect", () => {
        // noop en prototipo
    });
});

// Endpoint para reiniciar la partida rápido
app.post("/v1/reset", (_req, res) => {
    match = newMatch();
    NS.to("m1").emit("state_update", { P1: projectFor(match, "P1"), P2: projectFor(match, "P2") });
    res.json({ ok: true });
});

server.listen(PORT, () => {
    console.log(`[server] http://localhost:${PORT}`);
    console.log(`[ws]     namespace /arena  | path /ws`);
});

function getCount(namespace, room) {
    const set = namespace.adapter.rooms.get(room);
    return set ? set.size : 0;
}
