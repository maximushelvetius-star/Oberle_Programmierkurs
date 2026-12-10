"use strict";

function motionIsReduced() {
  return matchMedia("(prefers-reduced-motion: reduce)").matches || document.documentElement.dataset.motion === "paused";
}

// Native CSS/WAAPI: keine zusätzliche Animationsbibliothek und kein Dauer-Renderloop.
function initMotion() {
  const root = document.documentElement;
  const preference = matchMedia("(prefers-reduced-motion: reduce)");
  const finePointer = matchMedia("(hover: hover) and (pointer: fine)");
  const toggle = document.getElementById("motion-toggle");
  const progress = document.getElementById("scroll-progress");
  const scene = document.querySelector(".scene-depth");
  const hero = document.querySelector(".cinematic-hero");
  const cards = [...document.querySelectorAll(".card")];
  const magnets = [...document.querySelectorAll(".btn, .hero-secondary")];
  let paused = false;
  try { paused = localStorage.getItem("alltag-motion") === "paused"; } catch { /* Speicherung ist optional. */ }
  let frame = 0;
  let activeCard = null;
  let activeMagnet = null;
  let scrollDirty = true;
  let heroVisible = true;
  let metrics = { height: 1, heroHeight: 1 };
  const state = { x: 0, y: 0, tx: 0, ty: 0, mx: 0, my: 0, mtx: 0, mty: 0, scroll: 0, targetScroll: 0 };

  const measure = () => {
    metrics.height = Math.max(1, root.scrollHeight - innerHeight);
    metrics.heroHeight = Math.max(1, hero?.offsetHeight || 1);
    scrollDirty = true;
    schedule();
  };
  function schedule() {
    if (!frame && !document.hidden) frame = requestAnimationFrame(render);
  }
  function render() {
    frame = 0;
    if (document.hidden) return;
    if (scrollDirty) {
      state.targetScroll = Math.min(1, Math.max(0, scrollY / metrics.height));
      progress.style.transform = `scaleX(${state.targetScroll})`;
      scrollDirty = false;
    }
    if (motionIsReduced()) return;
    let settling = false;
    for (const [current, target] of [["x", "tx"], ["y", "ty"], ["mx", "mtx"], ["my", "mty"]]) {
      const delta = state[target] - state[current];
      state[current] = Math.abs(delta) < .05 ? state[target] : state[current] + delta * .14;
      if (Math.abs(delta) > .05) settling = true;
    }
    if (scene && heroVisible) {
      const parallax = Math.min(scrollY / metrics.heroHeight, 1) * 65;
      scene.style.transform = `translate3d(${state.x * 12}px,${state.y * 10 - parallax}px,0) rotateX(${-state.y * 5}deg) rotateY(${state.x * 7}deg)`;
    }
    if (activeMagnet) activeMagnet.element.style.translate = `${state.mx}px ${state.my}px`;
    if (settling) schedule();
  }

  function applyPreference() {
    root.dataset.motion = preference.matches || paused ? "paused" : "active";
    toggle.setAttribute("aria-pressed", String(preference.matches || paused));
    toggle.setAttribute("aria-label", preference.matches ? "Animationen durch Systemeinstellung reduziert" : paused ? "Animationen aktivieren" : "Animationen pausieren");
    toggle.innerHTML = `<span aria-hidden="true">${preference.matches || paused ? "▷" : "Ⅱ"}</span><span class="motion-label">Bewegung</span>`;
    toggle.disabled = preference.matches;
    if (motionIsReduced()) {
      cards.forEach(card => card.classList.add("is-visible"));
      document.querySelectorAll(".hero-enter").forEach(element => element.getAnimations().forEach(animation => animation.finish()));
      magnets.forEach(element => { element.style.translate = ""; });
      if (scene) scene.style.transform = "";
      if (activeCard) activeCard.card.classList.remove("pointer-active");
      state.tx = state.ty = state.mtx = state.mty = 0;
      activeMagnet = null;
    }
    if (typeof lastWeatherData !== "undefined" && lastWeatherData) renderWeatherChart(lastWeatherData);
    schedule();
  }
  toggle.addEventListener("click", () => {
    paused = !paused;
    try { localStorage.setItem("alltag-motion", paused ? "paused" : "active"); } catch { /* optional */ }
    applyPreference();
  });
  preference.addEventListener("change", applyPreference);
  applyPreference();

  if ("IntersectionObserver" in window) {
    document.body.classList.add("motion-ready");
    const reveal = new IntersectionObserver(entries => entries.forEach(entry => {
      if (entry.isIntersecting) { entry.target.classList.add("is-visible"); reveal.unobserve(entry.target); }
    }), { threshold: .09 });
    cards.forEach((card, index) => { card.style.setProperty("--reveal-delay", `${index === 1 ? 100 : 0}ms`); reveal.observe(card); });
    new IntersectionObserver(entries => {
      heroVisible = entries[0].isIntersecting;
      hero?.classList.toggle("scene-offscreen", !heroVisible);
    }).observe(hero);
    const moduleLinks = [...document.querySelectorAll(".module-strip a")];
    const sections = moduleLinks.map(link => document.querySelector(link.getAttribute("href"))).filter(Boolean);
    const sectionObserver = new IntersectionObserver(entries => entries.forEach(entry => {
      if (entry.isIntersecting) moduleLinks.forEach(link => {
        if (link.hash === `#${entry.target.id}`) link.setAttribute("aria-current", "location");
        else link.removeAttribute("aria-current");
      });
    }), { rootMargin: "-15% 0px -45% 0px" });
    sections.forEach(section => sectionObserver.observe(section));
  }

  hero?.addEventListener("pointermove", event => {
    if (!finePointer.matches || motionIsReduced() || event.pointerType !== "mouse") return;
    const rect = hero.getBoundingClientRect();
    state.tx = (event.clientX - rect.left) / rect.width * 2 - 1;
    state.ty = (event.clientY - rect.top) / rect.height * 2 - 1;
    schedule();
  }, { passive: true });
  hero?.addEventListener("pointerleave", () => { state.tx = state.ty = 0; schedule(); });

  cards.forEach(card => {
    const glow = document.createElement("span");
    glow.className = "pointer-glow";
    glow.setAttribute("aria-hidden", "true");
    card.prepend(glow);
    card.addEventListener("pointerenter", event => {
      if (!finePointer.matches || motionIsReduced() || event.pointerType !== "mouse") return;
      activeCard = { card, glow, rect: card.getBoundingClientRect(), x: 0, y: 0, scheduled: false };
      card.classList.add("pointer-active");
    });
    card.addEventListener("pointermove", event => {
      if (activeCard?.card !== card || motionIsReduced()) return;
      const entry = activeCard;
      entry.x = event.clientX - entry.rect.left - 200;
      entry.y = event.clientY - entry.rect.top - 200;
      if (!entry.scheduled) {
        entry.scheduled = true;
        requestAnimationFrame(() => {
          entry.scheduled = false;
          if (!document.hidden) entry.glow.style.transform = `translate3d(${entry.x}px,${entry.y}px,0)`;
        });
      }
    }, { passive: true });
    card.addEventListener("pointerleave", () => {
      card.classList.remove("pointer-active");
      if (activeCard?.card === card) activeCard = null;
    });
  });
  magnets.forEach(element => {
    element.addEventListener("pointerenter", event => {
      if (!finePointer.matches || motionIsReduced() || event.pointerType !== "mouse" || element.disabled || element.closest(".input-group")) return;
      activeMagnet = { element, rect: element.getBoundingClientRect() };
      state.mx = state.my = state.mtx = state.mty = 0;
    });
    element.addEventListener("pointermove", event => {
      if (activeMagnet?.element !== element || motionIsReduced()) return;
      const rect = activeMagnet.rect;
      state.mtx = Math.max(-6, Math.min(6, (event.clientX - rect.left - rect.width / 2) * .12));
      state.mty = Math.max(-5, Math.min(5, (event.clientY - rect.top - rect.height / 2) * .15));
      schedule();
    }, { passive: true });
    element.addEventListener("pointerleave", () => {
      element.style.translate = "0px 0px";
      if (activeMagnet?.element === element) { activeMagnet = null; state.mtx = state.mty = state.mx = state.my = 0; }
    });
    element.addEventListener("click", event => {
      if (motionIsReduced() || element.disabled) return;
      const rect = element.getBoundingClientRect();
      const ripple = document.createElement("span");
      ripple.className = "button-ripple";
      ripple.setAttribute("aria-hidden", "true");
      ripple.style.left = `${event.detail ? event.clientX - rect.left : rect.width / 2}px`;
      ripple.style.top = `${event.detail ? event.clientY - rect.top : rect.height / 2}px`;
      element.append(ripple);
      const animation = ripple.animate([{ transform: "translate(-50%,-50%) scale(0)", opacity: .45 }, { transform: "translate(-50%,-50%) scale(1)", opacity: 0 }], { duration: 600, easing: "ease-out" });
      animation.finished.then(() => ripple.remove(), () => ripple.remove());
    });
  });
  addEventListener("scroll", () => {
    scrollDirty = true;
    if (activeCard) activeCard.rect = activeCard.card.getBoundingClientRect();
    schedule();
  }, { passive: true });
  addEventListener("resize", measure, { passive: true });
  if ("ResizeObserver" in window) new ResizeObserver(measure).observe(document.body);
  document.addEventListener("visibilitychange", () => {
    root.classList.toggle("page-inactive", document.hidden);
    if (document.hidden) { cancelAnimationFrame(frame); frame = 0; }
    else measure();
  });
  measure();
}
