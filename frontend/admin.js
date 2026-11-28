(() => {
  "use strict";

  const loginPanel = document.getElementById("login-panel");
  const dashboard = document.getElementById("dashboard");
  const loginForm = document.getElementById("login-form");
  const loginError = document.getElementById("login-error");
  const rows = document.getElementById("booking-rows");
  const dashboardMessage = document.getElementById("dashboard-message");

  async function request(url, options = {}) {
    const response = await fetch(url, {
      ...options,
      headers: { ...(options.body ? { "content-type": "application/json" } : {}), ...options.headers },
    });
    if (response.status === 204) return null;
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "The request could not be completed.");
    return result;
  }

  function showDashboard(authenticated) {
    loginPanel.hidden = authenticated;
    dashboard.hidden = !authenticated;
    if (authenticated) loadBookings();
  }

  function makeCell(text, className) {
    const cell = document.createElement("td");
    if (className) cell.className = className;
    cell.textContent = text;
    return cell;
  }

  function appendBadge(cell, text, state) {
    const badge = document.createElement("span");
    badge.className = `badge ${state}`;
    badge.textContent = text;
    cell.append(badge);
  }

  function displayDate(value) {
    const [year, month, day] = value.split("-").map(Number);
    return new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", year: "numeric" })
      .format(new Date(year, month - 1, day, 12));
  }

  function buildRow(booking) {
    const row = document.createElement("tr");
    const nameCell = makeCell(booking.girlfriendName, "name-cell");
    const status = document.createElement("span");
    status.className = "sub-cell";
    status.textContent = booking.status;
    nameCell.append(status);
    if (booking.girlfriendEmail) {
      const email = document.createElement("span");
      email.className = "sub-cell";
      email.textContent = booking.girlfriendEmail;
      nameCell.append(email);
    }
    row.append(nameCell);

    const dateCell = makeCell(displayDate(booking.date));
    const time = document.createElement("span");
    time.className = "sub-cell";
    time.textContent = booking.timeLabel;
    dateCell.append(time);
    row.append(dateCell, makeCell(booking.location || "To be decided"), makeCell(booking.food));

    const confirmationCell = document.createElement("td");
    appendBadge(confirmationCell, booking.status, "confirmed");
    const created = document.createElement("span");
    created.className = "sub-cell";
    created.textContent = new Date(booking.createdAt).toLocaleString();
    confirmationCell.append(created);
    row.append(confirmationCell);

    const notificationCell = document.createElement("td");
    const notificationState = booking.notification.status;
    appendBadge(notificationCell, notificationState, notificationState);
    for (const [label, channel] of [["Telegram", booking.notification.telegram], ["Email", booking.notification.email]]) {
      if (!channel || channel.status === "not_requested") continue;
      const channelStatus = document.createElement("span");
      channelStatus.className = "sub-cell";
      channelStatus.textContent = `${label}: ${channel.status}`;
      notificationCell.append(channelStatus);
    }
    const channelErrors = [booking.notification.telegram?.lastError, booking.notification.email?.lastError].filter(Boolean);
    if (channelErrors.length || booking.notification.lastError) {
      const error = document.createElement("span");
      error.className = "sub-cell";
      error.textContent = channelErrors.join(" ") || booking.notification.lastError;
      notificationCell.append(error);
    } else if (booking.notification.sentAt) {
      const sentAt = document.createElement("span");
      sentAt.className = "sub-cell";
      sentAt.textContent = `Delivered ${new Date(booking.notification.sentAt).toLocaleString()}`;
      notificationCell.append(sentAt);
    }
    row.append(notificationCell);

    const actions = document.createElement("td");
    const group = document.createElement("div");
    group.className = "action-group";
    if (notificationState === "failed") {
      const retry = document.createElement("button");
      retry.className = "row-action";
      retry.type = "button";
      retry.textContent = "Retry";
      retry.addEventListener("click", () => retryNotification(booking.id, retry));
      group.append(retry);
    }
    const remove = document.createElement("button");
    remove.className = "row-action delete";
    remove.type = "button";
    remove.textContent = "Delete";
    remove.setAttribute("aria-label", `Delete booking for ${booking.girlfriendName}`);
    remove.addEventListener("click", () => deleteBooking(booking.id, booking.girlfriendName));
    group.append(remove);
    actions.append(group);
    row.append(actions);
    return row;
  }

  async function loadBookings() {
    dashboardMessage.className = "dashboard-message";
    dashboardMessage.textContent = "Loading confirmations...";
    try {
      const { bookings } = await request("/api/admin/bookings");
      rows.replaceChildren(...bookings.map(buildRow));
      document.getElementById("booking-count").textContent = String(bookings.length);
      document.getElementById("sent-count").textContent = String(bookings.filter((booking) => booking.notification.status === "sent").length);
      document.getElementById("failed-count").textContent = String(bookings.filter((booking) => booking.notification.status === "failed").length);
      document.getElementById("empty-state").hidden = bookings.length !== 0;
      dashboardMessage.textContent = bookings.length ? "" : "No bookings just yet.";
    } catch (error) {
      dashboardMessage.className = "dashboard-message error";
      dashboardMessage.textContent = error.message;
      if (error.message.includes("sign in")) showDashboard(false);
    }
  }

  async function retryNotification(id, button) {
    button.disabled = true;
    button.textContent = "Sending...";
    dashboardMessage.className = "dashboard-message";
    try {
      const result = await request(`/api/admin/bookings/${encodeURIComponent(id)}/retry`, { method: "POST", body: "{}" });
      dashboardMessage.textContent = result.booking.notification === "sent"
        ? "Notification delivered successfully."
        : result.booking.notificationError || "Notification could not be delivered. You can try again.";
      if (result.booking.notification !== "sent") dashboardMessage.classList.add("error");
      await loadBookings();
    } catch (error) {
      dashboardMessage.className = "dashboard-message error";
      dashboardMessage.textContent = error.message;
      button.disabled = false;
      button.textContent = "Retry";
    }
  }

  async function deleteBooking(id, name) {
    if (!window.confirm(`Delete the date booking for ${name}? This cannot be undone.`)) return;
    dashboardMessage.className = "dashboard-message";
    try {
      await request(`/api/admin/bookings/${encodeURIComponent(id)}`, { method: "DELETE" });
      dashboardMessage.textContent = "Booking deleted.";
      await loadBookings();
    } catch (error) {
      dashboardMessage.className = "dashboard-message error";
      dashboardMessage.textContent = error.message;
    }
  }

  loginForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    loginError.textContent = "";
    const button = loginForm.querySelector("button");
    button.disabled = true;
    try {
      await request("/api/admin/login", {
        method: "POST",
        body: JSON.stringify({
          username: loginForm.elements.username.value,
          password: loginForm.elements.password.value,
        }),
      });
      loginForm.reset();
      showDashboard(true);
    } catch (error) {
      loginError.textContent = error.message;
    } finally {
      button.disabled = false;
    }
  });

  document.getElementById("logout-button").addEventListener("click", async () => {
    try {
      await request("/api/admin/logout", { method: "POST", body: "{}" });
      showDashboard(false);
    } catch (error) {
      dashboardMessage.className = "dashboard-message error";
      dashboardMessage.textContent = error.message;
    }
  });
  document.getElementById("refresh-button").addEventListener("click", loadBookings);

  request("/api/admin/session")
    .then(({ authenticated }) => showDashboard(authenticated))
    .catch((error) => {
      loginPanel.hidden = false;
      loginError.textContent = `Could not connect to the admin service: ${error.message}`;
    });
})();
