# Kestrel radar model

Value: `fdv = tier median × (0.7 + 0.6 q) × growth × maturity`, floored at `0.25 × tvl`; `odds` is the
category's watchlist share widened by `q`; `expected_value = fdv × odds × selection_multiplier`, where the
multiplier is the diversity discount `0.84^k` and the global-tier fallback `0.4`. `implied_value_usd` is
`max(expected_value, 0.25 × tvl)`, then made strictly falling down the board.

Traded versus pre-token: board rows carry `token_status`. A pre-token row is valued by the model above. A
traded row that still reaches the board (a watchlist token that already issued) keeps `token_status:
"traded"` and its implied value is its own market cap, never a modelled FDV; those rows are the reference
point the pre-token estimates are read against. In the current snapshot all 226 board rows are pre-token.
