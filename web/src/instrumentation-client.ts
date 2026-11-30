export function onRouterTransitionStart() {
	window.dispatchEvent(new Event("dashboard-icons:navigation-start"))
}
