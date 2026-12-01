const toggle = document.querySelector(".password-toggle");
const input = document.querySelector("#password");
toggle?.addEventListener("click", () => {
  const visible = input.type === "password";
  input.type = visible ? "text" : "password";
  toggle.textContent = visible ? toggle.dataset.hide : toggle.dataset.show;
  toggle.setAttribute("aria-pressed", String(visible));
});
