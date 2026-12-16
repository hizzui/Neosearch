(() => {
  const SVG_NS = "http://www.w3.org/2000/svg";
  const state = {
    catalog: null,
    selectedId: "0",
    activeQuery: "",
    activeTrack: null,
    currentTracks: [],
    currentSource: "deezer",
    searchCache: new Map(),
  };

  const els = {
    svg: document.getElementById("graphSvg"),
    stage: document.getElementById("graphStage"),
    tooltip: document.getElementById("graphTooltip"),
    metricGenre: document.getElementById("metricGenre"),
    metricPop: document.getElementById("metricPop"),
    metricDeg: document.getElementById("metricDeg"),
    neighborChips: document.getElementById("neighborChips"),
    tracksHeading: document.getElementById("tracksHeading"),
    tracksMeta: document.getElementById("tracksMeta"),
    sourceBadge: document.getElementById("sourceBadge"),
    trackList: document.getElementById("trackList"),
    searchForm: document.getElementById("searchForm"),
    searchInput: document.getElementById("searchInput"),
    clearSearchBtn: document.getElementById("clearSearchBtn"),
    dock: document.getElementById("playerDock"),
    dockCover: document.getElementById("dockCover"),
    dockTitle: document.getElementById("dockTitle"),
    dockArtist: document.getElementById("dockArtist"),
    dockPlayBtn: document.getElementById("dockPlayBtn"),
    dockCurrent: document.getElementById("dockCurrent"),
    dockDuration: document.getElementById("dockDuration"),
    dockSeek: document.getElementById("dockSeek"),
    audio: document.getElementById("audioPlayer"),
  };

  function formatTime(sec) {
    const s = Math.max(0, Math.floor(sec || 0));
    const m = Math.floor(s / 60);
    const rem = s % 60;
    return `${m}:${String(rem).padStart(2, "0")}`;
  }

  function svgEl(tag, attrs = {}) {
    const node = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) {
      node.setAttribute(k, String(v));
    }
    return node;
  }

  function computeScale(nodes) {
    const xs = nodes.map((n) => n.x);
    const ys = nodes.map((n) => n.y);
    const minX = Math.min(...xs), maxX = Math.max(...xs);
    const minY = Math.min(...ys), maxY = Math.max(...ys);
    const padX = 76, padY = 58;
    const width = 760, height = 470;
    const spanX = Math.max(0.01, maxX - minX);
    const spanY = Math.max(0.01, maxY - minY);
    return {
      x: (val) => padX + ((val - minX) / spanX) * (width - padX * 2),
      y: (val) => padY + ((maxY - val) / spanY) * (height - padY * 2),
    };
  }

  function renderGraph() {
    const { nodes, links } = state.catalog;
    const byId = new Map(nodes.map((n) => [n.id, n]));
    const active = byId.get(state.selectedId) || nodes[0];
    const neighbors = new Set(active.connections || []);
    const scale = computeScale(nodes);

    els.svg.innerHTML = "";

    const bgEdges = svgEl("g");
    const hiEdges = svgEl("g");
    for (const link of links) {
      const a = byId.get(link.source);
      const b = byId.get(link.target);
      if (!a || !b) continue;
      const isHighlight = link.source === active.id || link.target === active.id;
      const line = svgEl("line", {
        x1: scale.x(a.x).toFixed(1),
        y1: scale.y(a.y).toFixed(1),
        x2: scale.x(b.x).toFixed(1),
        y2: scale.y(b.y).toFixed(1),
        stroke: isHighlight ? "#FACC15" : "#334155",
        "stroke-width": isHighlight ? "2.4" : "1.2",
        "stroke-opacity": isHighlight ? "0.95" : "0.75",
      });
      (isHighlight ? hiEdges : bgEdges).appendChild(line);
    }
    els.svg.appendChild(bgEdges);
    els.svg.appendChild(hiEdges);

    const nodesGroup = svgEl("g");
    for (const n of nodes) {
      const cx = scale.x(n.x);
      const cy = scale.y(n.y);
      const r = 9 + n.popularity * 1.45;
      const isSelected = n.id === active.id;
      const isNeighbor = neighbors.has(n.id);
      const fill = isSelected ? "#FACC15" : isNeighbor ? "#38BDF8" : "#A855F7";

      const g = svgEl("g", { class: "graph-node" });
      if (isSelected) {
        g.appendChild(
          svgEl("circle", {
            cx: cx.toFixed(1),
            cy: cy.toFixed(1),
            r: (r + 7).toFixed(1),
            fill: "rgba(250, 204, 21, 0.16)",
          })
        );
      }

      g.appendChild(
        svgEl("circle", {
          cx: cx.toFixed(1),
          cy: cy.toFixed(1),
          r: r.toFixed(1),
          fill,
          stroke: "#090D16",
          "stroke-width": "2.2",
        })
      );

      const label = svgEl("text", {
        x: cx.toFixed(1),
        y: (cy - r - 6).toFixed(1),
        "text-anchor": "middle",
      });
      label.textContent = n.name;
      g.appendChild(label);

      g.addEventListener("click", () => selectGenre(n.id));
      g.addEventListener("mouseenter", (e) => {
        els.tooltip.innerHTML =
          `<strong>${n.name}</strong><br/>Popularity: ${n.popularity}/10 · Connections: ${n.degree}`;
        els.tooltip.classList.remove("hidden");
        positionTooltip(e);
      });
      g.addEventListener("mousemove", positionTooltip);
      g.addEventListener("mouseleave", () => els.tooltip.classList.add("hidden"));

      nodesGroup.appendChild(g);
    }
    els.svg.appendChild(nodesGroup);

    els.metricGenre.textContent = active.name;
    els.metricPop.textContent = `${active.popularity} / 10`;
    els.metricDeg.textContent = String(active.degree);

    els.neighborChips.innerHTML = "";
    for (const nid of active.connections) {
      const nb = byId.get(nid);
      if (!nb) continue;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "chip";
      btn.textContent = nb.name;
      btn.addEventListener("click", () => selectGenre(nb.id));
      els.neighborChips.appendChild(btn);
    }
  }

  function positionTooltip(evt) {
    const rect = els.stage.getBoundingClientRect();
    const x = Math.min(rect.width - 170, Math.max(10, evt.clientX - rect.left + 12));
    const y = Math.min(rect.height - 54, Math.max(10, evt.clientY - rect.top - 12));
    els.tooltip.style.left = `${x}px`;
    els.tooltip.style.top = `${y}px`;
  }

  function renderTracks() {
    const tracks = state.currentTracks;
    els.sourceBadge.textContent = state.currentSource.toUpperCase();
    els.trackList.innerHTML = "";

    if (!tracks.length) {
      els.trackList.innerHTML = `<p class="muted">No preview tracks found for this query.</p>`;
      return;
    }

    tracks.forEach((track, idx) => {
      const card = document.createElement("div");
      const isPlaying =
        state.activeTrack && state.activeTrack.id === track.id && !els.audio.paused;
      card.className = `track-card${isPlaying ? " playing" : ""}`;

      const coverHtml = track.cover_url
        ? `<img class="track-cover" src="${track.cover_url}" alt="${escapeHtml(track.album || track.title)}" loading="lazy" />`
        : `<div class="track-cover-placeholder">${String(idx + 1).padStart(2, "0")}</div>`;

      card.innerHTML = `
        ${coverHtml}
        <div class="track-info">
          <div class="track-title">${idx + 1}. ${escapeHtml(track.title)}</div>
          <div class="track-sub">${escapeHtml(track.artist)}${track.album ? " · " + escapeHtml(track.album) : ""}</div>
        </div>
        <button type="button" class="track-play">${isPlaying ? "Pause" : "Play"}</button>
      `;

      card.querySelector(".track-play").addEventListener("click", () => toggleTrack(track));
      els.trackList.appendChild(card);
    });
  }

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function toggleTrack(track) {
    if (state.activeTrack && state.activeTrack.id === track.id) {
      if (els.audio.paused) {
        els.audio.play().catch(() => {});
      } else {
        els.audio.pause();
      }
      renderTracks();
      updateDockButton();
      return;
    }

    state.activeTrack = track;
    els.dock.classList.remove("hidden");
    els.dockTitle.textContent = track.title;
    els.dockArtist.textContent = track.artist;
    if (track.cover_url) {
      els.dockCover.src = track.cover_url;
      els.dockCover.classList.remove("hidden");
    } else {
      els.dockCover.classList.add("hidden");
    }
    els.audio.src = track.preview_url;
    els.audio.play().catch(() => {});
    renderTracks();
    updateDockButton();
  }

  function updateDockButton() {
    els.dockPlayBtn.textContent = els.audio.paused ? "Play" : "Pause";
  }

  function selectGenre(genreId) {
    state.selectedId = genreId;
    state.activeQuery = "";
    els.searchInput.value = "";
    els.clearSearchBtn.classList.add("hidden");

    const node = state.catalog.nodes.find((n) => n.id === genreId);
    const entry = state.catalog.tracks_by_genre[genreId] || { source: "fallback", tracks: [] };
    state.currentTracks = entry.tracks || [];
    state.currentSource = entry.source || "deezer";

    els.tracksHeading.textContent = `${node ? node.name : "Genre"} — Audio Previews`;
    els.tracksMeta.textContent = `${state.currentTracks.length} streamable 30s MP3 previews`;
    renderGraph();
    renderTracks();
  }

  function searchDeezerJsonp(query) {
    return new Promise((resolve, reject) => {
      const cbName = `__neosearch_cb_${Date.now()}_${Math.floor(Math.random() * 10000)}`;
      const script = document.createElement("script");
      const timer = setTimeout(() => {
        cleanup();
        reject(new Error("Deezer JSONP timeout"));
      }, 7000);

      function cleanup() {
        clearTimeout(timer);
        delete window[cbName];
        if (script.parentNode) script.parentNode.removeChild(script);
      }

      window[cbName] = (payload) => {
        cleanup();
        const raw = (payload && payload.data) || [];
        const seen = new Set();
        const tracks = [];
        for (const item of raw) {
          if (!item || !item.preview) continue;
          const title = item.title || "Untitled";
          const artist = (item.artist && item.artist.name) || "Unknown Artist";
          const key = `${title.toLowerCase()}::${artist.toLowerCase()}`;
          if (seen.has(key)) continue;
          seen.add(key);
          tracks.push({
            id: String(item.id),
            title,
            artist,
            album: (item.album && item.album.title) || "",
            cover_url: (item.album && (item.album.cover_medium || item.album.cover)) || "",
            preview_url: item.preview,
            duration_sec: item.duration || 30,
          });
          if (tracks.length >= 10) break;
        }
        resolve(tracks);
      };

      script.onerror = () => {
        cleanup();
        reject(new Error("Deezer JSONP network error"));
      };
      script.src = `https://api.deezer.com/search?q=${encodeURIComponent(query)}&limit=20&output=jsonp&callback=${cbName}`;
      document.head.appendChild(script);
    });
  }

  function searchLocalCatalog(query) {
    const q = query.toLowerCase();
    const seen = new Set();
    const matches = [];
    for (const node of state.catalog.nodes || []) {
      const entry = state.catalog.tracks_by_genre[node.id];
      if (!entry || !entry.tracks) continue;
      const genreMatches = node.name.toLowerCase().includes(q);
      for (const t of entry.tracks) {
        const hay = `${t.title} ${t.artist} ${t.album || ""}`.toLowerCase();
        if (!genreMatches && !hay.includes(q)) continue;
        const key = `${t.title.toLowerCase()}::${t.artist.toLowerCase()}`;
        if (seen.has(key)) continue;
        seen.add(key);
        matches.push(t);
        if (matches.length >= 12) return matches;
      }
    }
    return matches;
  }

  async function runCustomSearch(query) {
    const q = query.trim();
    if (!q) {
      selectGenre(state.selectedId);
      return;
    }

    state.activeQuery = q;
    els.clearSearchBtn.classList.remove("hidden");
    els.tracksHeading.textContent = `Search: "${q}"`;
    els.tracksMeta.textContent = "Querying Deezer public API...";

    const cacheKey = q.toLowerCase();
    if (state.searchCache.has(cacheKey)) {
      state.currentTracks = state.searchCache.get(cacheKey);
      state.currentSource = "cache";
      els.tracksMeta.textContent = `${state.currentTracks.length} cached results`;
      renderTracks();
      return;
    }

    try {
      const tracks = await searchDeezerJsonp(q);
      state.searchCache.set(cacheKey, tracks);
      state.currentTracks = tracks;
      state.currentSource = "deezer live";
      els.tracksMeta.textContent = `${tracks.length} live 30s previews from Deezer`;
      renderTracks();
    } catch {
      const localMatches = searchLocalCatalog(q);
      state.currentTracks = localMatches;
      state.currentSource = "catalog";
      els.tracksMeta.textContent = localMatches.length
        ? `${localMatches.length} matches in local catalog (live Deezer API unreachable)`
        : "No matches in local catalog (live Deezer API unreachable).";
      renderTracks();
    }
  }

  els.searchForm.addEventListener("submit", (e) => {
    e.preventDefault();
    runCustomSearch(els.searchInput.value);
  });

  els.clearSearchBtn.addEventListener("click", () => selectGenre(state.selectedId));

  els.dockPlayBtn.addEventListener("click", () => {
    if (!state.activeTrack) return;
    if (els.audio.paused) els.audio.play().catch(() => {});
    else els.audio.pause();
    updateDockButton();
    renderTracks();
  });

  els.audio.addEventListener("timeupdate", () => {
    const cur = els.audio.currentTime || 0;
    const dur = els.audio.duration || 30;
    els.dockSeek.max = String(dur);
    els.dockSeek.value = String(cur);
    els.dockCurrent.textContent = formatTime(cur);
    els.dockDuration.textContent = formatTime(dur);
  });

  els.audio.addEventListener("ended", () => {
    updateDockButton();
    renderTracks();
  });

  els.dockSeek.addEventListener("input", () => {
    els.audio.currentTime = Number(els.dockSeek.value);
  });

  async function init() {
    try {
      const resp = await fetch("./data/catalog.json", { cache: "no-store" });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      state.catalog = await resp.json();
      selectGenre("0");
    } catch (err) {
      els.tracksMeta.textContent = `Failed to load catalog: ${err.message}`;
    }
  }

  init();
})();
