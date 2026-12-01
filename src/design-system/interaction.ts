export function initializeInputModality() {
  const root = document.documentElement;
  if (root.dataset.inputModality) return;
  root.dataset.inputModality = "pointer";
  document.addEventListener(
    "pointerdown",
    () => {
      root.dataset.inputModality = "pointer";
    },
    { capture: true, passive: true },
  );
  document.addEventListener(
    "keydown",
    (event) => {
      if (
        [
          "Tab",
          "ArrowUp",
          "ArrowDown",
          "ArrowLeft",
          "ArrowRight",
          "Enter",
          " ",
        ].includes(event.key)
      )
        root.dataset.inputModality = "keyboard";
    },
    true,
  );
}
