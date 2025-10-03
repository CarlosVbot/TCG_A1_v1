import { CARD_DEFS } from "./cards.js";

const P1 = "P1", P2 = "P2";

export function newMatch(seed = "demo-seed") {
    const s = {
        seed,
        turn: { player: P1, phase: "MAIN" },
        stack: [],
        log: [],
        players: {
            [P1]: basePlayer(["ADEPT", "BOLT", "ADEPT", "BOLT"]),
            [P2]: basePlayer(["ADEPT", "BOLT", "ADEPT", "BOLT"])
        },
        cards: {},     // uid -> { uid, defId, owner, controller, zone, hp }
        nextUid: 1
    };
    // Roba 3 cartas por jugador
    for (let i = 0; i < 3; i++) drawOne(s, P1);
    for (let i = 0; i < 3; i++) drawOne(s, P2);
    return s;
}

function basePlayer(deckDefIds) {
    return { life: 10, deck: [...deckDefIds], hand: [], field: [], grave: [] };
}

function mkUid(s) { return String(s.nextUid++); }

function materialize(s, defId, owner) {
    const uid = mkUid(s);
    s.cards[uid] = { uid, defId, owner, controller: owner, zone: "DECK", hp: 1 };
    return uid;
}

function zoneRemove(list, uid) {
    const i = list.indexOf(uid);
    if (i >= 0) list.splice(i, 1);
}

function moveCard(s, uid, to) {
    const c = s.cards[uid];
    if (!c) return;
    const p = s.players[c.controller];
    if (c.zone === "HAND") zoneRemove(p.hand, uid);
    if (c.zone === "FIELD") zoneRemove(p.field, uid);
    if (c.zone === "GRAVE") zoneRemove(p.grave, uid);

    if (to === "HAND") p.hand.push(uid);
    if (to === "FIELD") p.field.push(uid);
    if (to === "GRAVE") p.grave.push(uid);
    c.zone = to;
}

export function isActionLegal(s, a, byPlayer) {
    if (a.type === "PLAY_CARD") {
        if (s.turn.player !== byPlayer) return false;
        const ci = s.cards[a.cardUid];
        return ci && ci.zone === "HAND" && ci.controller === byPlayer;
    }
    if (a.type === "END_TURN") return s.turn.player === byPlayer;
    if (a.type === "RESOLVE_TOP") return s.stack.length > 0;
    return true;
}

export function applyAction(s, a) {
    if (a.type === "PLAY_CARD") {
        const ci = s.cards[a.cardUid];
        if (!ci) return s;
        // Empuja resolución de "jugar" y efectos de onPlay
        s.stack.push({ kind: "PLAY_RESOLVE", sourceUid: ci.uid, controller: ci.controller });
        const def = CARD_DEFS[ci.defId];
        if (def && def.onPlay) {
            for (const eff of def.onPlay) s.stack.push(expandEffect(eff, ci.controller, ci.uid));
        }
        s.log.push({ t: Date.now(), a });
    } else if (a.type === "RESOLVE_TOP") {
        const top = s.stack.pop();
        if (top) resolveItem(s, top);
    } else if (a.type === "END_TURN") {
        s.turn.player = s.turn.player === P1 ? P2 : P1;
        s.turn.phase = "MAIN";
        s.log.push({ t: Date.now(), a });
    }
    return s;
}

function expandEffect(eff, controller, sourceUid) {
    return { ...eff, controller, sourceUid };
}

function resolveItem(s, item) {
    if (item.kind === "PLAY_RESOLVE") {
        moveCard(s, item.sourceUid, "FIELD");
        const def = CARD_DEFS[s.cards[item.sourceUid].defId];
        if (def && def.onEnterField) {
            for (const eff of def.onEnterField) s.stack.push(expandEffect(eff, item.controller, item.sourceUid));
        }
        return;
    }
    if (item.kind === "DRAW") {
        const who = item.player === "SELF" ? item.controller : opp(item.controller);
        for (let i = 0; i < item.amount; i++) drawOne(s, who);
        return;
    }
    if (item.kind === "DAMAGE") {
        const enemy = opp(item.controller);
        const targetUid = chooseEnemyTarget(s, enemy);
        if (!targetUid) return;
        const c = s.cards[targetUid];
        c.hp -= item.amount;
        if (c.hp <= 0) s.stack.push({ kind: "DESTROY", cardUid: c.uid, controller: item.controller });
        return;
    }
    if (item.kind === "DESTROY") {
        moveCard(s, item.cardUid, "GRAVE");
        // (Triggers onDestroy se pueden agregar luego)
        return;
    }
}

function chooseEnemyTarget(s, enemyId) {
    return s.players[enemyId].field[0] || null;
}

function drawOne(s, playerId) {
    const defId = s.players[playerId].deck.shift();
    if (!defId) return;
    const uid = materialize(s, defId, playerId);
    moveCard(s, uid, "HAND");
}

function opp(p) { return p === P1 ? P2 : P1; }

// Proyección de estado visible para un jugador
export function projectFor(s, viewer) {
    const mapCard = (uid) => {
        const ci = s.cards[uid];
        const d = CARD_DEFS[ci.defId];
        return { uid, name: d.name, type: d.type, defId: ci.defId, hp: ci.hp, zone: ci.zone };
    };
    const foe = opp(viewer);
    return {
        you: {
            life: s.players[viewer].life,
            hand: s.players[viewer].hand.map(mapCard),
            field: s.players[viewer].field.map(mapCard),
            grave: s.players[viewer].grave.map(mapCard)
        },
        foe: {
            life: s.players[foe].life,
            handCount: s.players[foe].hand.length,
            field: s.players[foe].field.map(mapCard),
            grave: s.players[foe].grave.map(mapCard)
        },
        turn: s.turn,
        stackSize: s.stack.length
    };
}
