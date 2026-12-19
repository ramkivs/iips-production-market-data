# EquiCore historical transport for the Dhan/W06 launcher

The wrapper defaults EquiCore to `http://127.0.0.1:8614`. It accepts a secure token parameter or inherits `IIPS_EQUICORE_TRANSPORT_TOKEN` from the launching process. An existing `IIPS_EQUICORE_BASE_URL` is honored unless `-EquiCoreBaseUrl` is explicitly supplied. This is separate from the market-data daemon's DPAPI credential; do not substitute that credential.

In the Windows operator shell, run your usual approved wrapper invocation with these additional options:

```powershell
$equicoreToken = Read-Host 'EquiCore transport token' -AsSecureString
try {
  & .\operator-scripts\Invoke-IipsDhanW06-AGI-DPAPI-Corrected.ps1 `
    -EquiCoreBaseUrl 'http://127.0.0.1:8614' `
    -EquiCoreTransportToken $equicoreToken `
    -StartServices
} finally {
  $equicoreToken.Dispose()
  Remove-Variable equicoreToken
}
```

Retain any other installation/data-root/policy arguments needed for your deployment. `-StartServices` performs the wrapper's existing guarded stop/start workflow; preflight alone cannot update an already-running server. No live quote is authorized by these options.

The child servers inherit both variables. The wrapper redacts token values in its environment snapshot and restores the caller's prior EquiCore environment on success or failure. No token is saved to source or evidence. Without a token the existing workflow remains usable, but EquiCore history remains unconfigured.

Ensure EquiCore is actually listening on port 8614 on the same Windows host as the IRR server and accepts the supplied token. Configuration does not prove connectivity, authorization, or data availability. After restart, explicitly select `EQUICORE_NSE_EOD` and retry the qualified NSE instrument's daily history. The browser must not receive this server-side token.

A token shared in chat should be rotated using the EquiCore operator procedure; enter the replacement only at the secure prompt.
