# Never emit arbitrary Nginx text, even when it resembles JSON. Only one complete
# fixed access schema with bounded numeric fields and a validated correlation ID
# may pass. Everything else becomes a finite, useful diagnostic category.
function emit(level,event,category) {
    printf "{\"level\":\"%s\",\"event\":\"%s\",\"category\":\"%s\"}\n",level,event,category;
    fflush();
}
function safe_id(value, parts,n) {
    if(value=="unavailable") return 1;
    n=split(value,parts,"-");
    return n==5 && length(value)==36 && value !~ /[^a-fA-F0-9-]/ && length(parts[1])==8 && length(parts[2])==4 && length(parts[3])==4 && length(parts[4])==4 && length(parts[5])==12;
}
{
    if($0 ~ /^\{"level":"info","event":"proxy_request","status":[1-5][0-9][0-9],"duration_seconds":[0-9]+(\.[0-9]+)?,"request_id":"[a-fA-F0-9-]+"\}$/ || $0 ~ /^\{"level":"info","event":"proxy_request","status":[1-5][0-9][0-9],"duration_seconds":[0-9]+(\.[0-9]+)?,"request_id":"unavailable"\}$/) {
        correlation=$0;
        sub(/^.*"request_id":"/,"",correlation);
        sub(/"\}$/, "",correlation);
        duration=$0;
        sub(/^.*"duration_seconds":/,"",duration);
        sub(/,"request_id":.*$/,"",duration);
        if(safe_id(correlation) && length(duration)<=12 && duration+0<=86400) { print $0; fflush(); next; }
    }
    if($0 ~ /\[emerg\]|\[alert\]|\[crit\]/) emit("error","proxy_configuration_failure","configuration");
    else if($0 ~ /connect\(\) failed/) emit("error","proxy_upstream_failure","connect");
    else if($0 ~ /upstream timed out/) emit("error","proxy_upstream_failure","timeout");
    else if($0 ~ /no live upstreams|host not found in upstream/) emit("error","proxy_upstream_failure","unavailable");
    else if($0 ~ /upstream prematurely closed/) emit("error","proxy_upstream_failure","connection_closed");
    else if($0 ~ /\[error\]/) emit("error","proxy_runtime_failure","runtime");
    else if($0 ~ /\[warn\]|can not modify|read.only/) emit("warn","proxy_warning","configuration");
    else if($0 ~ /docker-entrypoint|Configuration complete/) emit("info","proxy_startup","initialization");
    else emit("warn","proxy_unclassified_log","redacted");
}
