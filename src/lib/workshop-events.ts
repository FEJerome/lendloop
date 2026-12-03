export const SHOW_MY_REQUESTS_EVENT = "lendloop:show-my-requests";

export function showMyRequests() {
  window.dispatchEvent(new Event(SHOW_MY_REQUESTS_EVENT));
  document.getElementById("workshop")?.scrollIntoView({ behavior: "smooth", block: "start" });
}
