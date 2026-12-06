#!/usr/bin/env bash
# Print the cgroup-bounded CPU count so container runners on large bare-metal
# hosts (e.g., 32-thread ARC pods with limits.cpu=10) do not oversubscribe.
set -euo pipefail

host_cpus=$(nproc)
if [[ -r /sys/fs/cgroup/cpu.max ]]; then
  read -r quota period < /sys/fs/cgroup/cpu.max
  if [[ "$quota" != "max" && "$quota" -gt 0 && "$period" -gt 0 ]]; then
    cgroup_cpus=$(((quota + period - 1) / period))
    if [[ "$cgroup_cpus" -gt 0 && "$cgroup_cpus" -lt "$host_cpus" ]]; then
      echo "$cgroup_cpus"
      exit 0
    fi
  fi
fi
echo "$host_cpus"
