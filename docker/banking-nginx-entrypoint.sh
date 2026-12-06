#!/bin/sh
# Runtime-only FIFO; no raw engine stdout/stderr bypasses the classifier.
set -eu
umask 077
fifo="/tmp/banking-nginx-logs.$$.fifo"
mkfifo "$fifo"
awk -f /usr/local/lib/banking-proxy-log-filter.awk < "$fifo" &
filter_pid=$!
/docker-entrypoint.sh "$@" > "$fifo" 2>&1 &
engine_pid=$!
forward_quit() { kill -QUIT "$engine_pid" 2>/dev/null || :; }
trap forward_quit TERM INT QUIT
printf '%s\n' '{"level":"info","event":"proxy_started","category":"lifecycle"}'
set +e
while :; do
    wait "$engine_pid"
    status=$?
    if kill -0 "$engine_pid" 2>/dev/null; then continue; fi
    break
done
wait "$filter_pid"
filter_status=$?
rm -f "$fifo"
if [ "$filter_status" -ne 0 ] && [ "$status" -eq 0 ]; then status=1; fi
printf '{"level":"info","event":"proxy_stopped","category":"lifecycle","exit_code":%d}\n' "$status"
exit "$status"
