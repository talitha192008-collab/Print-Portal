const form = document.getElementById("orderForm");
const msg = document.getElementById("message");
const btn = document.getElementById("submitBtn");
form.addEventListener("submit", async (e) => {
  e.preventDefault(); msg.textContent = ""; btn.disabled = true; btn.textContent = "Submitting…";
  try {
    const api = window.PRINT_PORTAL_API;
    if (!api || api.includes("YOUR-RENDER-SERVICE")) throw new Error("Website setup incomplete: API URL has not been configured yet.");
    const response = await fetch(`${api}/api/orders`, { method: "POST", body: new FormData(form) });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Order failed.");
    msg.className = "message success";
    msg.textContent = `Order submitted. Your order number is #${data.order.id}. The shop will contact you.`;
    form.reset();
  } catch (err) { msg.className = "message error"; msg.textContent = err.message; }
  finally { btn.disabled = false; btn.textContent = "Submit print request"; }
});
