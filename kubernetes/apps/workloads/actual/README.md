# Actual Budget

Replaced by [Sure](../sure). All that is left is Actual's volume, `actual-data`, no longer protected
from deletion; Jacob confirmed it holds nothing he needs. The next step deletes this folder, and Argo CD
then deletes the volume.

A copy that an `actual-backup` run made in B2 (the bucket's `actual/` folder), if any, stays there.
