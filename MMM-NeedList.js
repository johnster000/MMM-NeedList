/* MMM-NeedList / MMM-NeedList.js
 *
 * Front-end display module. Renders a flat list of needed items.
 * Clicking an item strikes it through; after 60 s it is removed.
 * Clicking again before the timer fires cancels the removal.
 */

Module.register("MMM-NeedList", {

	// ---- defaults -------------------------------------------------

	defaults: {
		adminPort: 8082,
		updateFadeSpeed: 500,
		emptyMessage: "Nothing needed right now.",
		maxWidth: "300px",
		title: "Need List"
	},

	// ---- lifecycle -------------------------------------------------

	start: function () {
		this.items = [];
		this.loaded = false;
		this.pendingRemovals = {}; // itemId -> timeoutId

		this.sendSocketNotification("NEEDLIST_INIT", this.config);
	},

	getStyles: function () {
		return ["MMM-NeedList.css"];
	},

	socketNotificationReceived: function (notification, payload) {
		if (notification === "NEEDLIST_STATE") {
			this.items = payload.items || [];
			this.loaded = true;
			this.updateDom(this.config.updateFadeSpeed);
		}
	},

	// ---- rendering -------------------------------------------------

	getDom: function () {
		const wrapper = document.createElement("div");
		wrapper.className = "mmm-needlist-wrapper";
		wrapper.style.maxWidth = this.config.maxWidth;

		if (!this.loaded) {
			wrapper.innerHTML = "Loading...";
			wrapper.className += " dimmed light small";
			return wrapper;
		}

		// Header
		const header = document.createElement("div");
		header.className = "mmm-needlist-header";
		header.textContent = this.config.title;
		wrapper.appendChild(header);

		if (this.items.length === 0) {
			const empty = document.createElement("div");
			empty.className = "mmm-needlist-empty dimmed light small";
			empty.textContent = this.config.emptyMessage;
			wrapper.appendChild(empty);
			return wrapper;
		}

		const list = document.createElement("ul");
		list.className = "mmm-needlist-items";

		this.items.forEach((item) => {
			const li = document.createElement("li");
			li.className = "mmm-needlist-item";
			if (this.pendingRemovals[item.id]) {
				li.classList.add("removing");
			}

			const span = document.createElement("span");
			span.className = "needlist-text";
			span.textContent = item.text;
			span.addEventListener("click", () => {
				if (this.pendingRemovals[item.id]) {
					// Cancel removal
					clearTimeout(this.pendingRemovals[item.id]);
					delete this.pendingRemovals[item.id];
					li.classList.remove("removing");
				} else {
					// Start removal countdown
					li.classList.add("removing");
					this.pendingRemovals[item.id] = setTimeout(() => {
						delete this.pendingRemovals[item.id];
						this.sendSocketNotification("NEEDLIST_COMPLETE_ITEM", { itemId: item.id });
					}, 60000);
				}
			});

			li.appendChild(span);
			list.appendChild(li);
		});

		wrapper.appendChild(list);
		return wrapper;
	}
});
