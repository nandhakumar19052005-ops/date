(() => {
  "use strict";

  const storageKey = "romantic-date.selection";
  const submissionKey = "romantic-date.submission-id";
  const foodChoices = ["Pizza", "Sushi", "Burgers", "Pasta", "Tacos", "Starbucks"];
  const apiBaseUrl = String(window.ROMANTIC_DATE_API_BASE || "").replace(/\/+$/, "");
  const isStaticPreview = window.location.hostname.endsWith(".github.io") && !apiBaseUrl;
  const state = readSelection();
  const pages = Array.from(document.querySelectorAll(".page"));
  const arena = document.getElementById("button-arena");
  const noButton = document.getElementById("no-button");
  const noMessages = [
    "The \"no\" button seems a little shy...",
    "Hehe, that one is playing hard to get.",
    "I think it wants you to say yes 💕",
    "Nice try! It has places to be 🏃",
    "The puppy says: one more try? 🐶",
  ];
  const noDirections = [
    { x: -1, y: -1 }, { x: 0, y: -1 }, { x: 1, y: -1 }, { x: 1, y: 0 },
    { x: 1, y: 1 }, { x: 0, y: 1 }, { x: -1, y: 1 }, { x: -1, y: 0 },
  ];
  let noMoves = 0;
  let noDirectionIndex = 0;
  let advancing = false;
  let pendingTransition = null;
  let toastTimer;
  let audioContext;
  let musicTimer;
  let musicPlaying = false;
  let activeSubmissionId = "";

  function apiUrl(path) {
    return `${apiBaseUrl}${path}`;
  }

  function readSelection() {
    try {
      return JSON.parse(localStorage.getItem(storageKey) || "{}");
    } catch (error) {
      console.error("Could not read the saved invitation details:", error);
      return {};
    }
  }

  function saveSelection() {
    try {
      localStorage.setItem(storageKey, JSON.stringify(state));
    } catch (error) {
      console.error("Could not save your invitation details:", error);
      showToast("Your browser couldn't save this selection. Please keep this tab open.");
    }
  }

  if (state.confirmed) {
    state.confirmed = false;
    delete state.localOnlyConfirmation;
    saveSelection();
  }

  function showToast(message) {
    const toast = document.getElementById("toast");
    toast.textContent = message;
    toast.classList.add("visible");
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => toast.classList.remove("visible"), 3300);
  }

  function setPage(number) {
    pages.forEach((page, index) => {
      const active = index === number - 1;
      page.hidden = !active;
      page.classList.toggle("active", active);
    });
    document.getElementById("step-indicator").innerHTML = `${String(number).padStart(2, "0")} <span>—</span> ${String(pages.length).padStart(2, "0")}`;
    window.scrollTo({ top: 0, behavior: "smooth" });
    if (number === 5) renderSummary();
    if (number === 6) renderThankYou();
    if (number === 4) sprinkleFlowers();
  }

  function transitionTo(number, celebrate) {
    if (advancing) {
      pendingTransition = { number, celebrate };
      return;
    }
    advancing = true;
    if (celebrate) {
      heartBurst();
      confettiBurst();
    }
    const wash = document.getElementById("transition-wash");
    wash.classList.add("visible");
    window.setTimeout(() => {
      setPage(number);
      wash.classList.remove("visible");
      window.setTimeout(() => {
        advancing = false;
        if (pendingTransition) {
          const next = pendingTransition;
          pendingTransition = null;
          transitionTo(next.number, next.celebrate);
        }
      }, 250);
    }, celebrate ? 400 : 220);
  }

  function heartBurst() {
    const layer = document.getElementById("particle-layer");
    const heart = document.createElement("span");
    heart.className = "floating-heart";
    heart.textContent = "💖";
    heart.style.left = `${48 + Math.random() * 8}%`;
    heart.style.bottom = "34%";
    heart.style.fontSize = "3.6rem";
    heart.style.setProperty("--duration", "1.1s");
    heart.style.setProperty("--drift", "0px");
    layer.append(heart);
    window.setTimeout(() => heart.remove(), 1300);
    for (let index = 0; index < 19; index += 1) {
      const particle = document.createElement("span");
      particle.className = "floating-heart";
      particle.textContent = ["❤️", "💗", "💕", "♥"][index % 4];
      particle.style.left = `${45 + Math.random() * 10}%`;
      particle.style.bottom = `${33 + Math.random() * 8}%`;
      particle.style.fontSize = `${14 + Math.random() * 15}px`;
      particle.style.setProperty("--duration", `${.9 + Math.random() * .8}s`);
      particle.style.setProperty("--drift", `${(Math.random() - .5) * 380}px`);
      particle.style.setProperty("--turn", `${(Math.random() - .5) * 100}deg`);
      layer.append(particle);
      window.setTimeout(() => particle.remove(), 1900);
    }
  }

  function confettiBurst() {
    const colors = ["#d77b91", "#f0bf94", "#d9c7ed", "#f6d8d6", "#a45b71"];
    const layer = document.getElementById("particle-layer");
    for (let index = 0; index < 64; index += 1) {
      const piece = document.createElement("span");
      piece.className = "confetti-piece";
      piece.style.left = `${Math.random() * 100}%`;
      piece.style.setProperty("--confetti-color", colors[index % colors.length]);
      piece.style.setProperty("--duration", `${2 + Math.random() * 2.5}s`);
      piece.style.setProperty("--drift", `${(Math.random() - .5) * 230}px`);
      piece.style.animationDelay = `${Math.random() * .5}s`;
      layer.append(piece);
      window.setTimeout(() => piece.remove(), 5200);
    }
  }

  function sprinkleFlowers() {
    const layer = document.getElementById("particle-layer");
    for (let index = 0; index < 10; index += 1) {
      const flower = document.createElement("span");
      flower.className = "falling-flower";
      flower.textContent = ["✿", "❀", "🌸"][index % 3];
      flower.style.left = `${Math.random() * 100}%`;
      flower.style.setProperty("--duration", `${5 + Math.random() * 4}s`);
      flower.style.setProperty("--drift", `${(Math.random() - .5) * 170}px`);
      flower.style.animationDelay = `${Math.random() * 2}s`;
      layer.append(flower);
      window.setTimeout(() => flower.remove(), 11500);
    }
  }

  function moveNoButton() {
    if (!arena || !noButton) return;
    const direction = noDirections[noDirectionIndex];
    const radiusX = Math.min(96, Math.max(0, arena.clientWidth / 2 - noButton.offsetWidth / 2 - 5));
    const radiusY = Math.min(47, Math.max(0, arena.clientHeight / 2 - noButton.offsetHeight / 2 - 4));
    noButton.style.left = `${arena.clientWidth / 2 + direction.x * radiusX}px`;
    noButton.style.top = `${arena.clientHeight / 2 + direction.y * radiusY}px`;
    noDirectionIndex = (noDirectionIndex + 1) % noDirections.length;
    noMoves += 1;
    document.getElementById("no-message").textContent = noMessages[noMoves % noMessages.length];
  }

  function formatDate(dateString) {
    const [year, month, day] = dateString.split("-").map(Number);
    return new Intl.DateTimeFormat(undefined, { weekday: "long", month: "long", day: "numeric", year: "numeric" })
      .format(new Date(year, month - 1, day, 12));
  }

  function renderSummary() {
    const name = state.girlfriendName || "My favourite person";
    document.getElementById("summary-name").textContent = name;
    document.getElementById("summary-date").textContent = state.date ? formatDate(state.date) : "Choose a date";
    document.getElementById("summary-location").textContent = state.location || "To be decided";
    document.getElementById("summary-time").textContent = state.timeLabel || "Choose a time";
    document.getElementById("summary-food").textContent = state.food || "Choose a favourite";
    updateCountdown();
    document.getElementById("summary-status").textContent = state.confirmed ? "CONFIRMED ❤️" : "Waiting for your confirmation";
    document.getElementById("summary-status").className = state.confirmed ? "status-confirmed" : "status-pending";
    const message = document.getElementById("confirmation-message");
    if (state.confirmed) {
      message.className = "confirmation-message";
      if (isStaticPreview) {
        message.textContent = "Your yes is noted! 💕";
        document.getElementById("confirm-button").hidden = true;
        return;
      }
      const channels = state.notificationChannels || {};
      const deliveryMessages = [];
      if (channels.telegram === "sent") deliveryMessages.push("My Telegram notification was delivered.");
      else deliveryMessages.push("My Telegram notification could not be delivered.");
      const retryMessage = Object.values(channels).includes("failed")
        ? " Failed notifications can be retried from the admin dashboard."
        : "";
      message.textContent = `It's a date! Your booking is saved. ${deliveryMessages.join(" ")}${retryMessage}`;
      document.getElementById("confirm-button").hidden = true;
      return;
    }
    document.getElementById("confirm-button").hidden = false;
    message.textContent = "";
    message.className = "confirmation-message";
  }

  function renderThankYou() {
    document.getElementById("thank-you-date").textContent = state.date ? formatDate(state.date) : "Our special day";
    document.getElementById("thank-you-location").textContent = state.location || "We'll decide together";
    document.getElementById("thank-you-time").textContent = state.timeLabel || "Whenever you're free";
    document.getElementById("thank-you-food").textContent = state.food || "Something yummy";
    document.getElementById("thank-you-status").textContent = state.confirmed ? "CONFIRMED ❤️" : "Waiting for confirmation";
    updateCountdown();
  }

  function updateCountdown() {
    let message = "Choose a date to start the countdown 💕";
    if (state.date) {
      const now = new Date();
      const today = new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
      const daysLeft = Math.round((Date.parse(`${state.date}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
      if (Number.isFinite(daysLeft)) {
        message = daysLeft <= 0
          ? "It's date day! 💕"
          : `${daysLeft} ${daysLeft === 1 ? "day" : "days"} to our date! 💕`;
      }
    }
    document.getElementById("summary-countdown").textContent = message;
    document.getElementById("thank-you-countdown").textContent = message;
  }

  function createSubmissionId() {
    if (activeSubmissionId) return activeSubmissionId;
    try {
      const saved = localStorage.getItem(submissionKey);
      if (saved && /^[0-9a-f-]{36}$/i.test(saved)) {
        activeSubmissionId = saved;
      } else {
        activeSubmissionId = crypto.randomUUID();
        localStorage.setItem(submissionKey, activeSubmissionId);
      }
    } catch (error) {
      console.error("Could not create a saved submission ID:", error);
      activeSubmissionId = crypto.randomUUID();
    }
    return activeSubmissionId;
  }

  async function confirmDate() {
    const button = document.getElementById("confirm-button");
    const message = document.getElementById("confirmation-message");
    if (isStaticPreview) {
      state.confirmed = true;
      state.localOnlyConfirmation = true;
      saveSelection();
      renderSummary();
      confettiBurst();
      transitionTo(6, true);
      return;
    }
    button.disabled = true;
    button.innerHTML = '<span class="spinner-border spinner-border-sm" aria-hidden="true"></span> Saving our date...';
    message.className = "confirmation-message pending";
    message.textContent = "Saving your date and sending a little note...";
    try {
      const response = await fetch(apiUrl("/api/bookings"), {
        method: "POST",
        headers: { "content-type": "application/json", "Idempotency-Key": createSubmissionId() },
        body: JSON.stringify({
          girlfriendName: state.girlfriendName || "My favourite person",
          ...(state.location ? { location: state.location } : {}),
          date: state.date,
          timezoneOffset: new Date().getTimezoneOffset(),
          timeOption: state.timeOption,
          ...(state.customTime ? { customTime: state.customTime } : {}),
          food: state.food,
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Your date could not be saved.");
      state.confirmed = true;
      state.notification = result.booking.notification;
      state.notificationChannels = result.booking.notificationChannels;
      state.bookingId = result.booking.id;
      saveSelection();
      renderSummary();
      transitionTo(6, true);
    } catch (error) {
      button.disabled = false;
      button.innerHTML = 'YES, CONFIRM OUR DATE <span aria-hidden="true">❤️</span>';
      message.className = "confirmation-message error";
      message.textContent = error instanceof TypeError
        ? "I couldn't reach the date server. Please check your connection and try again."
        : error.message;
      console.error("Date confirmation failed:", error);
    }
  }

  function startMusic() {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) {
      showToast("This browser doesn't support the little soundtrack.");
      return;
    }
    if (musicTimer) window.clearInterval(musicTimer);
    audioContext = audioContext || new AudioContextClass();
    audioContext.resume().then(() => {
      if (!musicPlaying) return;
      const melody = [392, 440, 523.25, 440, 349.23, 392, 440, 392];
      let note = 0;
      const playNote = () => {
        if (!musicPlaying || audioContext.state !== "running") return;
        const oscillator = audioContext.createOscillator();
        const gain = audioContext.createGain();
        oscillator.type = "sine";
        oscillator.frequency.value = melody[note % melody.length];
        gain.gain.setValueAtTime(.0001, audioContext.currentTime);
        gain.gain.exponentialRampToValueAtTime(.035, audioContext.currentTime + .08);
        gain.gain.exponentialRampToValueAtTime(.0001, audioContext.currentTime + .45);
        oscillator.connect(gain);
        gain.connect(audioContext.destination);
        oscillator.start();
        oscillator.stop(audioContext.currentTime + .47);
        note += 1;
      };
      playNote();
      musicTimer = window.setInterval(playNote, 480);
    }).catch((error) => {
      musicPlaying = false;
      document.getElementById("music-toggle").setAttribute("aria-pressed", "false");
      console.error("Could not start the soundtrack:", error);
      showToast("The soundtrack couldn't start in this browser.");
    });
  }

  document.getElementById("girlfriend-name").value = state.girlfriendName || "";
  document.getElementById("girlfriend-name").addEventListener("input", (event) => {
    state.girlfriendName = event.currentTarget.value.trim();
    saveSelection();
  });
  if (Object.prototype.hasOwnProperty.call(state, "girlfriendEmail")) {
    delete state.girlfriendEmail;
    saveSelection();
  }
  document.getElementById("yes-button").addEventListener("click", () => transitionTo(2, true));

  noButton.addEventListener("pointerenter", moveNoButton);
  noButton.addEventListener("pointerdown", (event) => {
    if (event.pointerType === "touch") event.preventDefault();
    moveNoButton();
  });
  noButton.addEventListener("click", (event) => {
    event.preventDefault();
    moveNoButton();
  });
  document.addEventListener("pointermove", (event) => {
    if (event.pointerType === "touch" || !pages[0].classList.contains("active")) return;
    const rect = noButton.getBoundingClientRect();
    const distance = Math.hypot(event.clientX - (rect.left + rect.width / 2), event.clientY - (rect.top + rect.height / 2));
    if (distance < 80) moveNoButton();
  }, { passive: true });
  document.getElementById("continue-button").addEventListener("click", () => transitionTo(3, false));

  const dateInput = document.getElementById("date-input");
  dateInput.min = new Date(Date.now() - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
  dateInput.value = state.date || "";
  dateInput.addEventListener("change", () => {
    state.date = dateInput.value;
    saveSelection();
    document.getElementById("date-error").textContent = "";
  });
  const locationInput = document.getElementById("location-input");
  locationInput.value = state.location || "";
  locationInput.addEventListener("input", () => {
    state.location = locationInput.value.trim();
    saveSelection();
  });
  document.querySelectorAll(".time-option").forEach((button) => {
    button.setAttribute("aria-pressed", String(state.timeOption === button.dataset.time));
    button.addEventListener("click", () => {
      state.timeOption = button.dataset.time;
      state.customTime = "";
      document.getElementById("custom-time-checkbox").checked = false;
      document.getElementById("custom-time-input").hidden = true;
      document.querySelectorAll(".time-option").forEach((option) => option.setAttribute("aria-pressed", String(option === button)));
      saveSelection();
    });
  });
  const customCheckbox = document.getElementById("custom-time-checkbox");
  const customTimeInput = document.getElementById("custom-time-input");
  customCheckbox.checked = state.timeOption === "Custom";
  customTimeInput.hidden = !customCheckbox.checked;
  customTimeInput.value = state.customTime || "";
  customCheckbox.addEventListener("change", () => {
    state.timeOption = customCheckbox.checked ? "Custom" : "";
    state.customTime = "";
    customTimeInput.hidden = !customCheckbox.checked;
    document.querySelectorAll(".time-option").forEach((option) => option.setAttribute("aria-pressed", "false"));
    if (customCheckbox.checked) customTimeInput.focus();
    saveSelection();
  });
  customTimeInput.addEventListener("change", () => {
    state.customTime = customTimeInput.value;
    saveSelection();
  });

  document.getElementById("date-continue-button").addEventListener("click", () => {
    const error = document.getElementById("date-error");
    const today = new Date(Date.now() - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
    if (!state.date || state.date < today) error.textContent = "Please pick today or a future date.";
    else if (!state.timeOption || (state.timeOption === "Custom" && !state.customTime)) error.textContent = "Choose a time of day or a specific time.";
    else {
      state.timeLabel = state.timeOption === "Custom"
        ? new Date(`2000-01-01T${state.customTime}`).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })
        : state.timeOption;
      saveSelection();
      transitionTo(4, false);
    }
  });
  document.querySelectorAll(".food-option").forEach((button) => {
    button.setAttribute("aria-pressed", String(state.food === button.dataset.food));
    button.addEventListener("click", () => {
      state.food = button.dataset.food;
      document.querySelectorAll(".food-option").forEach((option) => option.setAttribute("aria-pressed", String(option === button)));
      document.getElementById("food-error").textContent = "";
      saveSelection();
    });
  });
  document.getElementById("food-continue-button").addEventListener("click", () => {
    if (!foodChoices.includes(state.food)) {
      document.getElementById("food-error").textContent = "Pick one delicious option before we continue.";
      return;
    }
    saveSelection();
    transitionTo(5, false);
  });
  document.getElementById("confirm-button").addEventListener("click", confirmDate);
  document.getElementById("restart-button").addEventListener("click", () => {
    localStorage.removeItem(storageKey);
    localStorage.removeItem(submissionKey);
    window.location.reload();
  });
  document.getElementById("thank-you-restart-button").addEventListener("click", () => {
    localStorage.removeItem(storageKey);
    localStorage.removeItem(submissionKey);
    window.location.reload();
  });
  document.getElementById("music-toggle").addEventListener("click", (event) => {
    musicPlaying = !musicPlaying;
    event.currentTarget.setAttribute("aria-pressed", String(musicPlaying));
    event.currentTarget.setAttribute("aria-label", musicPlaying ? "Pause romantic background music" : "Play romantic background music");
    if (musicPlaying) startMusic();
    else {
      window.clearInterval(musicTimer);
      musicTimer = null;
      if (audioContext) audioContext.suspend();
    }
  });
  window.setInterval(updateCountdown, 60_000);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) updateCountdown();
  });
})();
