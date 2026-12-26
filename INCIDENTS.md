# Incidents

Six reported bugs in Lead Desk, their root causes, fixes, and regression tests.

---

# Incident 1: Missing Leads in Daily Summary

## Reported Problem
Leads submitted late at night are missing from the following morning's summary.

## Root Cause
In `server/lib/digest.js`, `digestWindow()` computed the start of the day as:

```js
const start = new Date(`${ymd}T00:00:00`);