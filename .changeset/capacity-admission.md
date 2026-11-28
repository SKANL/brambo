---
'@brambodev/resources': minor
'@brambodev/session': patch
'@brambodev/cli': minor
---

Add the admission decision as a primitive. `decideAdmission` answers whether work may start from numbers rather than a guess: free bytes minus bytes already promised minus the request, compared against a floor that must SURVIVE the work. `observeDiskCapacity` reports the volume's free and total bytes from `bavail`, so blocks reserved for root are not counted as available exactly when the disk is full.

`brambo workspace capacity [--need-bytes <n>] [--reserve-floor-bytes <n>] [--reserved-bytes <n>]` reports the volume and, when a requirement is given, the verdict. A denial is an answer and exits 0; an absent volume exits 1.
