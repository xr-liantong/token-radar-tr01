# Kestrel radar model

Value: `fdv = tier median × (0.7 + 0.6 q) × growth × maturity`, floored at `0.25 × tvl`; `odds` is the
category's watchlist share widened by `q`; `expected_value = fdv × odds × selection_multiplier`, where the
multiplier is the diversity discount `0.84^k` and the global-tier fallback `0.4`. `implied_value_usd` is
`max(expected_value, 0.25 × tvl)`, then made strictly falling down the board.

Traded versus pre-token: board rows carry `token_status`. A pre-token row is valued by the model above. A
traded row that still reaches the board (a watchlist token that already issued) keeps `token_status:
"traded"` and its implied value is its own market cap, never a modelled FDV; those rows are the reference
point the pre-token estimates are read against. In the current snapshot all 226 board rows are pre-token.

Farm conclusion: every radar row carries `net_per_hour_usd`, the one number a reader can rank plans by.
The net is spooled off the row's **band**, never its own headline value: a row's band is its category tier,
its sector tier or the whole market, and `band_p25_usd` is that band's linearly interpolated p25 implied
value (a band with fewer than three rows borrows the whole board's p25). Then
`net = band_p25_usd × 0.02 − cost_usd`, where `cost_usd` is the gas named by the row's farm steps (capital
that stays locked is not counted), and `hours = time_minutes / 60 + 24`, adding one full day of holding.
Negative values are shown, never clipped. The two constants are the 2 per cent stake and the 24 hour
overhead; both appear in `radar.method.farm_basis`.

Method numbers are measured, never typed in: `r2_train` / `r2_holdout` come from an OLS fit of log(mcap) on
log(TVL) and 7-day growth over the traded protocols, split by sha256(slug) order with the first fifth held
out; `brier` / `brier_prior` from a logistic launch fit against the watchlist; `walk_forward_multiple` is
the holdout's median predicted value over its median actual mcap. When a number cannot be measured the model
writes `null` rather than a guess.
