const params = new URLSearchParams(window.location.search);
const state = params.get("state") || "notice-card.rest.light.canvas-a";
const [, interaction = "rest", theme = "light", backdrop = "canvas-a"] = state.split(".");

document.body.dataset.state = state;
document.body.dataset.theme = theme;
document.body.dataset.backdrop = backdrop;

const card = document.querySelector("[data-capture-id=notice-card]");
card.classList.toggle("is-hovered", interaction === "hover");

