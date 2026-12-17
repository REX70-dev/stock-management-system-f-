# StockPilot Frontend 2

A separate local product performance and inventory prototype. The original frontend folder is kept intact.

## Run locally

```powershell
cd "C:\Users\risha\OneDrive\Desktop\stcok manmnt ai\frontend2"
npm run dev
```

Open http://localhost:8081. Product and movement data save in this browser using local storage; no backend is required for the prototype.

## Included

- Light and monochrome dark themes, animated landing screen, dashboard, inventory, and multi-product forecasts.
- Inventory and stock movement history persist across reloads.
- Forecast-based reorder suggestions target roughly 45 days of demand, respecting each product's reorder level.
- Export the catalog and six-month forecast to CSV, or download a JSON backup that includes products and movement history.
- Demo data is labeled; CSV import can append products or replace the catalog.
- Hover a chart series to highlight it and view details. At-risk items use a red perimeter glow.

Sample import file: `/data/sample.csv`.
