# Customer e-menu

Apply the Supabase migrations through `0026_public_table_menu.sql` in order. The menu uses public functions that return catalog information and accept table requests. Staff approve requests in Cashier POS to create unpaid orders.

In Admin → Settings → Customer e-menu, enable the menu, save the business address name, and download each table's QR code. The address name is the business's unique slug. Changing it invalidates old links and printed codes.

## Business subdomains

Set `NEXT_PUBLIC_MENU_BASE_DOMAIN` to your domain, for example `example.com`, in the web build environment. Rebuild and deploy the web Worker. A business named `hang-kafe` then uses `https://hang-kafe.example.com` and its table codes use `/t/<table-id>`.

In Cloudflare, add a proxied wildcard DNS record for `*.example.com` pointing to your web application's hostname, and attach the Worker to the route `*.example.com/*` in the zone. Ensure HTTPS is active for the wildcard hostname. Keep your existing POS hostname working. Configure the Worker route in Cloudflare or in the deployment's Wrangler configuration.

Without a base domain, links use `/menu/<slug>?table=<table-id>` on the current origin. For phone testing on a local network, open Admin using the computer's LAN address before downloading the QR. A localhost link only works on the device hosting the server.
