/*
 * Einbettung der Buchungsseite auf fremden Webseiten.
 *
 *   <div data-kalender="organisation/meeting-typ"></div>
 *   <script src="https://<app>/embed.js" async></script>
 *
 * Popup-Variante: <a href="https://<app>/organisation/meeting-typ" data-kalender-popup>Termin buchen</a>
 * Name und E-Mail vorausfüllen: data-kalender-name="Kim Muster" data-kalender-email="kim@firma.de"
 * Sprache festlegen, z.B. auf der englischen Fassung einer Webseite: data-kalender-lang="en" (oder "de")
 * Dauer vorauswählen, wenn Kunden zwischen mehreren wählen: data-kalender-duration="60"
 * Person vorauswählen, wenn Kunden sich aussuchen, bei wem der Termin ist: data-kalender-host="anna-sommer"
 * Nach einer Buchung wird auf window das Ereignis "kalender:booked" ausgelöst (detail: { start, event, pending }).
 * pending ist true, wenn der Gastgeber den Termin noch bestätigen muss. Ist am Meeting-Typ eine Seite für danach
 * eingetragen, geht es anschließend dort weiter.
 */
(function () {
  if (window.__kalenderEmbed) return;
  window.__kalenderEmbed = true;

  var script = document.currentScript || document.querySelector('script[src*="embed.js"]');
  var base = new URL(script.src).origin;
  var frames = [];
  var texts = { de: { title: "Terminbuchung", close: "Schließen" }, en: { title: "Book an appointment", close: "Close" } };

  /** Ohne Angabe gilt für Titel und Schließen-Knopf die Sprache der Webseite. */
  function textsFor(el) {
    var lang = el.getAttribute("data-kalender-lang") || document.documentElement.lang || "de";
    return /^de/i.test(lang) ? texts.de : texts.en;
  }

  function makeFrame(el, path, loading) {
    var iframe = document.createElement("iframe");
    var url = new URL(base + "/embed/" + path.replace(/^\/+/, ""));
    ["name", "email", "lang", "duration", "host"].forEach(function (field) {
      var value = el.getAttribute("data-kalender-" + field);
      if (value) url.searchParams.set(field, value);
    });
    iframe.src = url.href;
    iframe.title = textsFor(el).title;
    iframe.loading = loading;
    iframe.style.cssText = "width:100%;border:0;min-height:600px;display:block;background:transparent";
    iframe.setAttribute("allow", "clipboard-write");
    frames.push(iframe);
    return iframe;
  }

  function mountInline() {
    document.querySelectorAll("[data-kalender]:not([data-kalender-mounted])").forEach(function (el) {
      el.setAttribute("data-kalender-mounted", "1");
      el.appendChild(makeFrame(el, el.getAttribute("data-kalender"), "lazy"));
    });
  }

  /** Als <dialog> bleibt die Tastatur im Fenster, und beim Schließen geht es an der alten Stelle weiter. */
  function openPopup(link) {
    var target = new URL(link.getAttribute("data-kalender-popup") || link.href, base);
    var dialog = document.createElement("dialog");
    dialog.setAttribute("aria-label", textsFor(link).title);
    dialog.style.cssText =
      "box-sizing:border-box;width:100vw;max-width:none;height:100vh;max-height:none;margin:0;border:0;padding:24px 12px;overflow:auto;background:rgba(15,23,42,.6)";
    var box = document.createElement("div");
    box.style.cssText = "position:relative;max-width:960px;margin:0 auto;background:#fff;border-radius:12px;overflow:hidden;padding-top:44px";
    var close = document.createElement("button");
    close.type = "button";
    close.setAttribute("aria-label", textsFor(link).close);
    close.textContent = "×";
    close.style.cssText =
      "position:absolute;top:0;right:4px;width:44px;height:44px;font-size:28px;line-height:1;border:0;background:none;cursor:pointer;color:#475569;z-index:1";
    close.onclick = function () {
      dialog.close();
    };
    dialog.onclick = function (e) {
      if (e.target === dialog) dialog.close();
    };
    dialog.onclose = function () {
      frames.splice(frames.indexOf(frame), 1);
      dialog.remove();
    };
    var frame = makeFrame(link, target.pathname + target.search, "eager");
    box.appendChild(close);
    box.appendChild(frame);
    dialog.appendChild(box);
    document.body.appendChild(dialog);
    dialog.showModal();
  }

  document.addEventListener("click", function (e) {
    var link = e.target.closest && e.target.closest("[data-kalender-popup]");
    if (!link) return;
    e.preventDefault();
    openPopup(link);
  });

  window.addEventListener("message", function (e) {
    if (e.origin !== base || !e.data || typeof e.data.type !== "string") return;
    var frame = frames.find(function (f) {
      return f.contentWindow === e.source;
    });
    if (!frame) return;
    if (e.data.type === "kalender:resize" && typeof e.data.height === "number") {
      frame.style.minHeight = "0";
      frame.style.height = Math.max(300, Math.ceil(e.data.height)) + "px";
    } else if (e.data.type === "kalender:booked") {
      window.dispatchEvent(new CustomEvent("kalender:booked", { detail: { start: e.data.start, event: e.data.event, pending: e.data.pending === true } }));
      if (/^https?:\/\//i.test(e.data.continueAt)) window.location.assign(e.data.continueAt);
    } else if (e.data.type === "kalender:close" && frame.closest("dialog")) {
      frame.closest("dialog").close();
    }
  });

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", mountInline);
  else mountInline();
})();
