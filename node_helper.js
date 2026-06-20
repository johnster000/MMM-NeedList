/* MMM-NeedList / node_helper.js
 *
 * Responsibilities:
 *  - Persist items to a JSON file on disk
 *  - Append a line to a log file whenever an item is completed
 *  - Run a separate express server (own port) for the admin portal
 *  - Push state to the front-end module via socket notifications
 */

const NodeHelper = require("node_helper");
const express = require("express");
const fs = require("fs");
const path = require("path");

module.exports = NodeHelper.create({

	// ---- lifecycle -------------------------------------------------

	start: function () {
		this.dataDir = path.join(this.path, "data");
		this.itemsFile = path.join(this.dataDir, "items.json");
		this.logFile = path.join(this.dataDir, "completed.log");
		this.adminServer = null;

		this.ensureDataFiles();
		console.log(`[MMM-NeedList] node_helper started, data dir: ${this.dataDir}`);
	},

	socketNotificationReceived: function (notification, payload) {
		if (notification === "NEEDLIST_INIT") {
			this.config = payload;
			this.startAdminServer();
			this.sendState();
		}

		if (notification === "NEEDLIST_GET_STATE") {
			this.sendState();
		}

		if (notification === "NEEDLIST_COMPLETE_ITEM") {
			const itemId = payload && payload.itemId;
			const data = this.readData();
			const item = data.items.find(i => i.id === itemId);
			if (item) {
				this.appendLog(`COMPLETED\t${item.text}`);
				data.items = data.items.filter(i => i.id !== itemId);
				this.writeData(data);
				this.sendState();
			}
		}
	},

	// ---- data helpers -------------------------------------------------

	ensureDataFiles: function () {
		if (!fs.existsSync(this.dataDir)) {
			fs.mkdirSync(this.dataDir, { recursive: true });
		}
		if (!fs.existsSync(this.itemsFile)) {
			fs.writeFileSync(this.itemsFile, JSON.stringify({ items: [] }, null, 2));
		}
		if (!fs.existsSync(this.logFile)) {
			fs.writeFileSync(this.logFile, "");
		}
	},

	readData: function () {
		try {
			return JSON.parse(fs.readFileSync(this.itemsFile, "utf8"));
		} catch (err) {
			console.error("[MMM-NeedList] Failed to read items.json:", err);
			return { items: [] };
		}
	},

	writeData: function (data) {
		try {
			fs.writeFileSync(this.itemsFile, JSON.stringify(data, null, 2));
			return true;
		} catch (err) {
			console.error("[MMM-NeedList] Failed to write items.json:", err);
			return false;
		}
	},

	appendLog: function (line) {
		const timestamp = new Date().toISOString();
		fs.appendFileSync(this.logFile, `${timestamp}\t${line}\n`);
	},

	sendState: function () {
		this.sendSocketNotification("NEEDLIST_STATE", this.readData());
	},

	// ---- admin server -------------------------------------------------

	startAdminServer: function () {
		if (this.adminServer) return;

		const port = (this.config && this.config.adminPort) || 8082;
		const app = express();

		app.use(express.json());
		app.use(express.urlencoded({ extended: true }));
		app.use("/", express.static(path.join(this.path, "admin", "public")));

		// Get all items
		app.get("/api/state", (req, res) => {
			res.json(this.readData());
		});

		// Add an item
		app.post("/api/items", (req, res) => {
			const text = (req.body && req.body.text || "").trim();
			if (!text) return res.status(400).json({ error: "text is required" });
			const data = this.readData();
			const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
			data.items.push({ id, text, createdAt: new Date().toISOString() });
			this.writeData(data);
			this.sendState();
			res.json({ ok: true });
		});

		// Mark an item complete -> logged and removed
		app.post("/api/items/:id/complete", (req, res) => {
			const data = this.readData();
			const item = data.items.find(i => i.id === req.params.id);
			if (!item) return res.status(404).json({ error: "no such item" });
			this.appendLog(`COMPLETED\t${item.text}`);
			data.items = data.items.filter(i => i.id !== req.params.id);
			this.writeData(data);
			this.sendState();
			res.json({ ok: true });
		});

		// Edit an item's text
		app.put("/api/items/:id", (req, res) => {
			const text = (req.body && req.body.text || "").trim();
			if (!text) return res.status(400).json({ error: "text is required" });
			const data = this.readData();
			const item = data.items.find(i => i.id === req.params.id);
			if (!item) return res.status(404).json({ error: "no such item" });
			item.text = text;
			this.writeData(data);
			this.sendState();
			res.json({ ok: true });
		});

		// Delete an item without logging it
		app.delete("/api/items/:id", (req, res) => {
			const data = this.readData();
			data.items = data.items.filter(i => i.id !== req.params.id);
			this.writeData(data);
			this.sendState();
			res.json({ ok: true });
		});

		// Get completion history
		app.get("/api/history", (req, res) => {
			let entries = [];
			try {
				if (fs.existsSync(this.logFile)) {
					const raw = fs.readFileSync(this.logFile, "utf8");
					entries = raw.trim().split("\n").filter(Boolean).map(line => {
						const [timestamp, , ...textParts] = line.split("\t");
						return { timestamp, text: textParts.join("\t") || "" };
					}).reverse();
				}
			} catch (err) {
				console.error("[MMM-NeedList] Failed to read history:", err);
			}
			res.json({ entries });
		});

		// Delete a history entry by timestamp
		app.delete("/api/history/:timestamp", (req, res) => {
			const ts = req.params.timestamp;
			try {
				if (fs.existsSync(this.logFile)) {
					const raw = fs.readFileSync(this.logFile, "utf8");
					const kept = raw.split("\n").filter(line => line.split("\t")[0] !== ts);
					fs.writeFileSync(this.logFile, kept.join("\n"));
				}
			} catch (err) {
				console.error("[MMM-NeedList] Failed to delete history entry:", err);
				return res.status(500).json({ error: "failed to delete entry" });
			}
			res.json({ ok: true });
		});

		this.adminServer = app.listen(port, () => {
			console.log(`[MMM-NeedList] Admin portal listening on port ${port}`);
		});
	},

	stop: function () {
		if (this.adminServer) {
			this.adminServer.close();
		}
	}
});
