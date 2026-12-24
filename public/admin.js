const api = window.PRINT_PORTAL_API;
const tokenInput = document.getElementById("token");
const ordersEl = document.getElementById("orders");
const message = document.getElementById("adminMessage");
const headers = () => ({ "x-admin-token": tokenInput.value.trim(), "Content-Type": "application/json" });
document.getElementById("loadBtn").addEventListener("click", loadOrders);
async function request(url, options={}) {
  const r = await fetch(`${api}${url}`, { ...options, headers: { ...headers(), ...(options.headers || {}) } });
  const d = await r.json(); if (!r.ok) throw new Error(d.error || "Request failed"); return d;
}
async function loadOrders() {
  message.textContent = "Loading…"; ordersEl.innerHTML = "";
  try {
    const data = await request("/api/admin/orders");
    message.textContent = `${data.orders.length} order(s) loaded.`;
    if (!data.orders.length) { ordersEl.textContent = "No orders yet."; return; }
    ordersEl.innerHTML = data.orders.map(o => `<article class="panel order" data-id="${o.id}">
      <div class="orderhead"><h3>Order #${o.id} — ${escapeHtml(o.customer_name)}</h3><span>${new Date(o.created_at).toLocaleString()}</span></div>
      <p><b>Phone:</b> ${escapeHtml(o.phone)} ${o.email ? ` · ${escapeHtml(o.email)}` : ""}</p>
      <p><b>Print:</b> ${o.copies} copies · ${o.paper_size} · ${o.print_type === "bw" ? "B&W" : "Colour"} · ${o.sides}</p>
      <p><b>File:</b> ${escapeHtml(o.original_filename)} (${Math.ceil(o.file_size/1024)} KB)</p>
      ${o.notes ? `<p><b>Notes:</b> ${escapeHtml(o.notes)}</p>` : ""}
      <div class="grid">
        <label>Status<select class="status">${["pending","accepted","printing","ready","completed","cancelled"].map(s=>`<option ${s===o.status?"selected":""}>${s}</option>`).join("")}</select></label>
        <label>Payment<select class="payment"><option value="unpaid" ${o.payment_status==="unpaid"?"selected":""}>Unpaid</option><option value="paid" ${o.payment_status==="paid"?"selected":""}>Paid</option></select></label>
      </div>
      <div class="actions"><button class="save">Save update</button><button class="pdf secondary">Get PDF link</button></div><p class="inline-message"></p>
    </article>`).join("");
    ordersEl.querySelectorAll(".order").forEach(card => {
      card.querySelector(".save").addEventListener("click", async () => {
        const note = card.querySelector(".inline-message");
        try {
          await request(`/api/admin/orders/${card.dataset.id}`, { method:"PATCH", body: JSON.stringify({ status: card.querySelector(".status").value, paymentStatus: card.querySelector(".payment").value }) });
          note.textContent = "Saved.";
        } catch(e) { note.textContent = e.message; }
      });
      card.querySelector(".pdf").addEventListener("click", async () => {
        const note = card.querySelector(".inline-message");
        try { const d = await request(`/api/admin/orders/${card.dataset.id}/pdf`); window.open(d.url, "_blank", "noopener"); note.textContent = "Private PDF link opens for 60 seconds."; }
        catch(e) { note.textContent = e.message; }
      });
    });
  } catch(e) { message.textContent = e.message; }
}
function escapeHtml(s) { return String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c])); }
