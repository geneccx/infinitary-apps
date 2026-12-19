import { once } from "node:events";
import { Readable, Writable } from "node:stream";
import { cardSchema } from "@shared/cards";
import { CONNECTION_CLOSE, FETCH_SOURCE_PATH } from "@shared/connection";
import type { DeviceGrant } from "@shared/devices";
import type { TaskBoard } from "@shared/tasks";
import { describe, expect, it } from "vitest";
import type { WebSocket } from "ws";
import { connectClient } from "../../../tests/helpers/connectionClient";
import { home, standInCore } from "../../../tests/helpers/connectionHome";
import { pausedDevice } from "../../../tests/helpers/pausedDevice";
import { beatOnRunningTime } from "../../../tests/helpers/runningBeat";
import { slowLink } from "../../../tests/helpers/slowLink";
import { dialHome, fetchFromHome } from "../devices/dial";
import type { CoreDispatch } from "../dispatcher";
import type { ConnectionOptions, ViewDeviceContact } from "./connection";
import { FRAME_PARTS } from "./frameParts";

/** A card whose body is about `bytes` long, as a long-running computer's grown record holds. */
function heavyCard(bytes: number) {
  const line = "<p>The harbour log kept every tide, mooring and pilot boat of the season.</p>";
  return cardSchema.parse({
    id: "card-harbour-log",
    title: "The season's harbour log",
    author: "firstmate",
    priority: 15,
    meta: "First mate",
    body: line.repeat(Math.ceil(bytes / line.length)),
    actions: [],
    status: "ready",
    createdAt: 1000,
    lifecycleId: "harbour-life",
    offerId: "harbour-offer",
    seen: true,
  });
}

type BeatEvery = NonNullable<ConnectionOptions["beatEvery"]>;

/** The heartbeat's timer as the app runs it: an interval on the wall clock. */
const beatOnWallClock: BeatEvery = (beat, ms) => {
  const timer = setInterval(beat, ms);
  return () => clearInterval(timer);
};

/**
 * A heartbeat timed by `beatEvery` that holds the whole worker for `ms` just after a beat, once `next` is called
 * - after its ping is written and before anything has read it - as a long garbage collection does.
 */
function stallingBeat(beatEvery: BeatEvery, ms: number) {
  let armed = false;
  let held = 0;
  return {
    beatEvery: ((beat, every) =>
      beatEvery(() => {
        beat();
        if (!armed) return;
        armed = false;
        setImmediate(() => {
          Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
          held++;
        });
      }, every)) as BeatEvery,
    next: () => {
      armed = true;
    },
    held: () => held,
  };
}

// INF-2669: the home's ping waited behind everything it was sending, so a device on a slow link was cut while it
// was still receiving.
describe("pacing and liveness", () => {
  // This home pings every 100 ms and lets nothing go ahead of an answer (`aheadTrips: 0`), so it writes one 1 KiB
  // piece and its ping at a time. The relay passes a little more than that each 20 ms step, so the device answers
  // every step, and the 20 KiB push takes about half a second: over four heartbeats. Were the ping behind the whole
  // push, the device would answer nothing for over two heartbeats and be cut. Letting more go ahead spaces the
  // answers nearly a heartbeat this short apart (INF-2984); the outbox's own tests cover how much goes ahead.
  it("keeps a device that receives a long push slowly, and delivers it whole on one connection", async () => {
    const at = await home({ heartbeatMs: 100, pieceBytes: 1024, aheadTrips: 0 });
    const grant = await at.join();
    const link = await slowLink(at.at, 64 * 1024);
    try {
      const heard: ViewDeviceContact[] = [];
      at.connection.onViewDevice((contact) => heard.push(contact));
      const device = await connectClient(grant, { dial: link.dial });
      const card = heavyCard(20 * 1024);
      at.events.emit("inf:cards", [card]);
      const push = await Promise.race([
        device.push((received) => received.channel === "inf:cards"),
        device.closed.then((code) => {
          throw new Error(`The home cut the device (${code}) before the push arrived`);
        }),
      ]);
      const [received] = push.payload as { id: string; body: string }[];
      expect(received?.id).toBe(card.id);
      expect(received?.body).toBe(card.body);
      expect(heard).toEqual([{ deviceId: grant.deviceId, contact: "in-reach" }]);
      await device.close();
    } finally {
      await link.close();
    }
  });

  // These devices run in the home's own worker, so a stall of it holds them with the home. On the wall clock the
  // beat that comes as a stall ends has read nothing from the device since the last beat, not even the pong to a
  // ping it had no time to read, and cuts it. The test homes beat on the time the worker ran
  // (`tests/helpers/runningBeat.ts`), so the device answers first.
  it("keeps a device on a slow link through stalls of their shared worker right after a heartbeat", async () => {
    const stall = stallingBeat(beatOnRunningTime, 250);
    const at = await home({
      heartbeatMs: 100,
      pieceBytes: 1024,
      aheadTrips: 0,
      beatEvery: stall.beatEvery,
    });
    const grant = await at.join();
    const link = await slowLink(at.at, 64 * 1024);
    try {
      // One stall while the welcome is still on its way down, one while the push is.
      const device = await connectClient(grant, {
        open: async () => {
          const socket = await dialHome(grant, link.dial);
          socket.once("open", stall.next);
          return socket;
        },
      });
      expect(stall.held()).toBe(1);
      stall.next();
      const card = heavyCard(20 * 1024);
      at.events.emit("inf:cards", [card]);
      const push = await Promise.race([
        device.push((received) => received.channel === "inf:cards"),
        device.closed.then((code) => {
          throw new Error(`The home cut the device (${code}) before the push arrived`);
        }),
      ]);
      expect(stall.held()).toBe(2);
      const [received] = push.payload as { id: string; body: string }[];
      expect(received?.body).toBe(card.body);
      await device.close();
    } finally {
      await link.close();
    }
  });

  it("fails a device's dial with the home's close when a heartbeat cuts it before its welcome", async () => {
    // The same stall on the wall clock, as the app's own heartbeat runs.
    const stall = stallingBeat(beatOnWallClock, 250);
    const at = await home({
      heartbeatMs: 100,
      pieceBytes: 1024,
      aheadTrips: 0,
      beatEvery: stall.beatEvery,
    });
    const grant = await at.join();
    const link = await slowLink(at.at, 64 * 1024);
    try {
      const dialing = connectClient(grant, {
        open: async () => {
          const socket = await dialHome(grant, link.dial);
          socket.once("open", stall.next);
          return socket;
        },
      });
      await expect(dialing).rejects.toThrow(
        "The home closed the connection (1006) before it was caught up",
      );
      expect(stall.held()).toBe(1);
    } finally {
      await link.close();
    }
  });

  // INF-2832: a phone hears a message only once it has arrived whole, so a long one came to it as one long silence.
  // A piece's length follows the rate the device's answers measure, so this home lets nothing go ahead of an
  // answer (`aheadTrips: 0`): every piece stays one `pieceBytes` long on any link, and the push spans 96 of them.
  it("sends a long push in parts to a device that reads them, and as one message to one that does not", async () => {
    const at = await home({ heartbeatMs: 250, pieceBytes: 1024, aheadTrips: 0 });
    // INF-3042: current peers need no retired name; older views still negotiate it.
    const reads = await connectClient(await at.join());
    const named = await connectClient(await at.join("view", "Named older view"), {
      protocolVersion: "14.0.0",
      changes: [FRAME_PARTS],
    });
    const older = await connectClient(await at.join("view", "Older Mac"), {
      protocolVersion: "14.0.0",
    });
    const [readsBefore, namedBefore, olderBefore] = [reads.joined, named.joined, older.joined];
    const card = heavyCard(96 * 1024);
    at.events.emit("inf:cards", [card]);
    for (const device of [reads, named, older]) {
      const push = await Promise.race([
        device.push((received) => received.channel === "inf:cards"),
        device.closed.then((code) => {
          throw new Error(`The home cut the device (${code}) before the push arrived`);
        }),
      ]);
      const [received] = push.payload as { id: string; body: string }[];
      expect(received?.body).toBe(card.body);
    }
    expect(reads.joined).toBe(readsBefore + 1);
    expect(named.joined).toBe(namedBefore + 1);
    expect(older.joined).toBe(olderBefore);
    await reads.close();
    await named.close();
    await older.close();
  });

  // #356 (INF-10325's part E): on a 190 ms link with 2% loss a 44 B card answer waited 5,794 ms behind long reads.
  // Here a long card list is being sent when the view asks a 121 KiB read and then one whose answer is 44 B: the
  // long read has not begun, so the short answer goes ahead of it, after the card list ends whole.
  it("answers a short read ahead of a long one that has not begun, behind the push being sent", async () => {
    const long = heavyCard(121 * 1024);
    let reads = 0;
    const core = standInCore();
    const dispatch = (async (channel, args, actor) => {
      if (channel !== "inf:cards:list") return core.dispatch(channel, args, actor);
      reads++;
      return reads === 1 ? [long] : [];
    }) as CoreDispatch;
    const at = await home({ dispatch, heartbeatMs: 1_000, pieceBytes: 1024 });
    const grant = await at.join();
    // Fast enough that the 217 KiB it carries crosses in about a second, within the test's limit on a busy
    // runner, and slow enough that the card list is still being sent when both reads arrive.
    const link = await slowLink(at.at, 256 * 1024);
    try {
      const device = await connectClient(grant, { dial: link.dial });
      const arrived: string[] = [];
      at.events.emit("inf:cards", [heavyCard(96 * 1024)]);
      const pushed = device.push((received) => received.channel === "inf:cards");
      const longRead = device.invoke("inf:cards:list", []).then((cards) => {
        arrived.push(`read of ${cards.length} card`);
      });
      const shortRead = device.invoke("inf:cards:list", []).then((cards) => {
        arrived.push(`read of ${cards.length} cards`);
      });
      await pushed.then(() => arrived.push("card list pushed"));
      await Promise.all([longRead, shortRead]);
      expect(arrived).toEqual(["card list pushed", "read of 0 cards", "read of 1 card"]);
      await device.close();
    } finally {
      await link.close();
    }
  });

  // INF-14289's review of #1487: a link that slowed after a fast spell still carries what the faster one sent ahead of
  // an answer, in pieces a quarter of that window long, so the next pong waits a whole piece's time at the new rate.
  // The device pings the home a third of a heartbeat apart, as a Mac's link and the phone do every 10 s against the
  // home's 30 s, and its pings travel the other way at once. At 32 KiB a second the 96 KiB push takes about three
  // seconds, six of these heartbeats, and pieces measured on the fast link are longer than two of them.
  it("keeps a device that pings it while a link that slowed after a fast spell drains what went ahead", async () => {
    const heartbeatMs = 500;
    const at = await home({ heartbeatMs });
    const grant = await at.join();
    const link = await slowLink(at.at, 256 * 1024 * 1024);
    try {
      const heard: ViewDeviceContact[] = [];
      at.connection.onViewDevice((contact) => heard.push(contact));
      const device = await connectClient(grant, { dial: link.dial, pingMs: heartbeatMs / 3 });
      const cardsPushed = (card: ReturnType<typeof heavyCard>) => {
        const after = device.pushes.at(-1)?.seq ?? 0;
        at.events.emit("inf:cards", [card]);
        return Promise.race([
          device.push((push) => push.channel === "inf:cards" && push.seq > after),
          device.closed.then((code) => {
            throw new Error(`The home cut the device (${code}) before the push arrived`);
          }),
        ]);
      };
      // As long as the card list #1487's readings measured, one at a time: a newer card list replaces one still
      // waiting, and measures nothing.
      for (let n = 0; n < 3; n++) await cardsPushed(heavyCard(1_001_035));
      link.slowTo(32 * 1024);
      const card = heavyCard(96 * 1024);
      const push = await cardsPushed(card);
      const [received] = push.payload as { body: string }[];
      expect(received?.body).toBe(card.body);
      expect(heard).toEqual([{ deviceId: grant.deviceId, contact: "in-reach" }]);
      await device.close();
    } finally {
      await link.close();
    }
  });

  // INF-14357's report: after the home's process is held for a whole heartbeat, the beat that comes as it wakes ran
  // before the home read what its devices sent while it was held, so it cut a device whose answer was waiting there.
  // These devices share the home's worker, so the hold holds them too: the answering one writes its pong to the
  // beat's ping and is then held, its pong unread as one that arrived while the home was held; the silent one stops
  // reading at that beat and answers nothing.
  it("keeps a device whose answer waited unread while the home was held for a heartbeat, and cuts a silent one", async () => {
    const heartbeatMs = 250;
    let beats = 0;
    let atBeat: (() => void) | undefined;
    const at = await home({
      heartbeatMs,
      beatEvery: (beat, every) =>
        beatOnWallClock(() => {
          beats++;
          beat();
          const run = atBeat;
          atBeat = undefined;
          run?.();
        }, every),
    });
    const answering = await at.join("view", "Answering Mac");
    const silent = await at.join("view", "Silent Mac");
    const heard: ViewDeviceContact[] = [];
    at.connection.onViewDevice((contact) => heard.push(contact));
    let holdOnPing = false;
    let heldUntilBeat = 0;
    let pingsAfterHold = 0;
    let heardTwoBeats = () => {};
    const twoBeatsAfterHold = new Promise<void>((resolve) => {
      heardTwoBeats = resolve;
    });
    const answeringDevice = await connectClient(answering, {
      open: async () => {
        const socket = await dialHome(answering);
        // ws writes its pong before it emits `ping`.
        socket.on("ping", () => {
          if (heldUntilBeat > 0 && ++pingsAfterHold === 2) heardTwoBeats();
          if (!holdOnPing) return;
          holdOnPing = false;
          Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, heartbeatMs * 1.6);
          heldUntilBeat = beats;
        });
        return socket;
      },
    });
    let silentSocket: WebSocket | undefined;
    const silentDevice = await connectClient(silent, {
      open: async () => {
        silentSocket = await dialHome(silent);
        return silentSocket;
      },
    });
    let silentGoneAtBeat = 0;
    at.connection.onViewDevice(({ deviceId, contact }) => {
      if (deviceId === silent.deviceId && contact === "gone") silentGoneAtBeat = beats;
    });
    atBeat = () => {
      silentSocket?.pause();
      holdOnPing = true;
    };
    await Promise.race([
      twoBeatsAfterHold,
      answeringDevice.closed.then((code) => {
        throw new Error(`The home cut the answering device (${code}) after the hold`);
      }),
    ]);
    expect(heard.filter((contact) => contact.deviceId === answering.deviceId)).toEqual([
      { deviceId: answering.deviceId, contact: "in-reach" },
    ]);
    // Silent since the beat before the hold, it is cut by the first beat after it, the second of its silence.
    expect(silentGoneAtBeat).toBe(heldUntilBeat + 1);
    await answeringDevice.close();
    silentSocket?.resume();
    await silentDevice.closed;
  });

  // INF-15678: on a long record the window's reload asked the whole board several times at once, about 21.5 MB
  // each, and the home cut it as behind on those answers, so it read everything again and was cut again, about
  // twenty times a minute. Scaled down: three answers each three quarters of a 256 KiB limit, and a push behind them.
  it("keeps a view that asks long reads together past the limit, and answers each whole", async () => {
    const limit = 256 * 1024;
    // Each id is 14 bytes in the answer's JSON, quoted and with its comma.
    const done = Array.from(
      { length: Math.floor((limit * 0.75) / 14) },
      (_, i) => `task-${String(i).padStart(6, "0")}`,
    );
    const board: TaskBoard = {
      seq: 1,
      at: 1,
      projects: [],
      tasks: [],
      links: [],
      closedLeftOut: { done: { harbour: done } },
    };
    const core = standInCore();
    let answered = 0;
    const dispatch = (async (channel, args, actor) => {
      if (channel !== "inf:tasks:board") return core.dispatch(channel, args, actor);
      answered++;
      return board;
    }) as CoreDispatch;
    const problems: string[] = [];
    const at = await home({
      dispatch,
      maxBufferedBytes: limit,
      onProblem: (text) => problems.push(text),
    });
    const grant = await at.join();
    const device = await connectClient(grant);
    const reads = [1, 2, 3].map(() => device.invoke("inf:tasks:board", []));
    await expect.poll(() => answered).toBe(3);
    at.events.emit("inf:models:changed", { ok: true });
    const heard = await Promise.race([
      device.closed.then((code) => ({ closed: code })),
      Promise.all(reads).then((answers) => ({ answers })),
    ]);
    expect(problems).toEqual([]);
    expect(heard).toEqual({ answers: [board, board, board] });
    await device.push((pushed) => pushed.channel === "inf:models:changed");
    await device.close();
  });

  // Answers count for nothing toward the limit, so a device is cut as behind only on what the home sends it
  // unasked, such as these pushes. This heartbeat is too slow to cut it first; past the half the pacing lets go
  // ahead, the pushes wait in its outbox.
  it("cuts a device as behind on pushes it does not read, naming what waited", async () => {
    const problems: string[] = [];
    const at = await home({
      heartbeatMs: 60_000,
      maxBufferedBytes: 256 * 1024,
      onProblem: (text) => problems.push(text),
    });
    const grant = await at.join();
    const frozen = await pausedDevice(grant);
    const text = "The pilot boat came in on the evening tide. ".repeat(800);
    for (let i = 0; i < 40 && problems.length === 0; i++)
      at.events.emit("inf:event", { type: "firstmate_reply", text });
    expect(problems).toEqual([
      expect.stringMatching(/^cut a view connection from a view device as behind: .*pushes/),
    ]);
    frozen.ws.resume();
    expect(await frozen.closed).toBe(CONNECTION_CLOSE.behind);
  });

  it("still cuts a device that stops reading, though the home has more to send it", async () => {
    const at = await home({ heartbeatMs: 100, pieceBytes: 1024 });
    const grant = await at.join();
    const heard: ViewDeviceContact[] = [];
    at.connection.onViewDevice((contact) => heard.push(contact));
    const frozen = await pausedDevice(grant);
    await expect.poll(() => heard.at(-1)?.contact).toBe("in-reach");
    at.events.emit("inf:cards", [heavyCard(96 * 1024)]);
    await expect.poll(() => heard.at(-1)?.contact, { timeout: 2_000 }).toBe("gone");
    frozen.ws.resume();
    await frozen.closed;
  });
});

// INF-5635's plan, piece 3: Match sends a committed source archive to a computer that runs work,
// committed code only.
describe("this home's source, for a computer it asks to build it", () => {
  const COMMIT = "e".repeat(40);
  const archive = Buffer.from("the committed tree, packed");
  const source = () => ({
    commit: COMMIT,
    archive: () => {
      const stream = Readable.from([archive]);
      return { stream, ended: once(stream, "end").then(() => {}), stop: () => stream.destroy() };
    },
  });
  const fetchSource = (grant: DeviceGrant, commit: string) => {
    const came: Buffer[] = [];
    const sink = new Writable({
      write(chunk: Buffer, _encoding, done) {
        came.push(chunk);
        done();
      },
    });
    return fetchFromHome(grant, sink, {}, { path: FETCH_SOURCE_PATH, body: { commit } }).then(() =>
      Buffer.concat(came),
    );
  };

  it("sends a computer that runs work the commit this home runs, counted as it is sent", async () => {
    const at = await home({ source });
    const sent: number[] = [];
    at.connection.onAppSent((_deviceId, bytes) => sent.push(bytes));
    const grant = await at.join("work", "Mac mini");
    expect(await fetchSource(grant, COMMIT)).toEqual(archive);
    expect(sent.reduce((total, bytes) => total + bytes, 0)).toBe(archive.length);
  });

  it("refuses another commit, a home that runs no source, and a device that runs no work", async () => {
    const at = await home({ source });
    const grant = await at.join("work", "Mac mini");
    await expect(fetchSource(grant, "f".repeat(40))).rejects.toMatchObject({ refused: "none" });
    const view = await at.join("view", "Laptop");
    await expect(fetchSource(view, COMMIT)).rejects.toMatchObject({ refused: "unknown" });
    const plain = await home();
    await expect(fetchSource(await plain.join("work", "Mac mini"), COMMIT)).rejects.toMatchObject({
      refused: "none",
    });
  });
});
