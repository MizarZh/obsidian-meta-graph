#!/usr/bin/env bash
# Run a Linux UI test on a private Wayland compositor, including its popups.
# The client inherits no connection to the login desktop or its session bus.
set -euo pipefail
umask 077
if (( $# == 0 )); then
	echo "Usage: $0 COMMAND [ARG...]" >&2
	exit 64
fi
for program in kwin_wayland dbus-run-session wayland-info; do
	command -v "$program" >/dev/null || {
		echo "Virtual display requires $program. No test was started." >&2
		exit 69
	}
done

session=$(mktemp -d /tmp/meta-graph-wayland.XXXXXXXX)
cleanup() {
	# Only remove the private directory allocated by this invocation.
	[[ $session == /tmp/meta-graph-wayland.???????? ]] && rm -rf -- "$session"
}
trap cleanup EXIT

# Start D-Bus with the private socket name so that activated services also
# stay on this display. KWin itself must have no parent Wayland connection.
env -i PATH="$PATH" LANG=C.UTF-8 HOME="$session" \
	XDG_RUNTIME_DIR="$session" XDG_CONFIG_HOME="$session/config" \
	XDG_DATA_HOME="$session/data" XDG_CACHE_HOME="$session/cache" \
	XDG_STATE_HOME="$session/state" XDG_SESSION_TYPE=wayland \
	WAYLAND_DISPLAY=meta-graph-test \
	dbus-run-session -- bash -euo pipefail -c '
		env -u WAYLAND_DISPLAY kwin_wayland --virtual \
			--width 1600 --height 1050 --socket "$WAYLAND_DISPLAY" \
			--no-lockscreen --no-global-shortcuts --no-kactivities \
			>"$XDG_RUNTIME_DIR/kwin.log" 2>&1 &
		compositor=$!
		shutdown() {
			kill "$compositor" 2>/dev/null || true
			wait "$compositor" 2>/dev/null || true
		}
		trap shutdown EXIT
		for attempt in {1..120}; do
			kill -0 "$compositor" 2>/dev/null || break
			if [[ -S $XDG_RUNTIME_DIR/$WAYLAND_DISPLAY ]] &&
				timeout 2 wayland-info >/dev/null 2>&1; then
				"$@"
				exit 0
			fi
			sleep 0.05
		done
		echo "Private Wayland display unavailable. No test was started." >&2
		tail -n 10 "$XDG_RUNTIME_DIR/kwin.log" >&2
		exit 69
	' meta-graph-ui "$@"
