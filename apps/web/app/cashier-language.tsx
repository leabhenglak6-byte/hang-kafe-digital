"use client";

import type { Locale } from "@pos/shared";

const KM: Record<string, string> = {
  Home: "ទំព័រដើម", Sell: "លក់", Orders: "ការបញ្ជាទិញ", Tables: "តុ", All: "ទាំងអស់",
  "Theme color": "ពណ៌ផ្ទៃ", "Shift report": "របាយការណ៍វេន", "Lock screen": "ចាក់សោអេក្រង់",
  "Cashier home": "ទំព័រអ្នកគិតលុយ", "New order": "ការបញ្ជាទិញថ្មី", "Shift sales": "ការលក់ក្នុងវេន",
  "Expected cash": "សាច់ប្រាក់រំពឹងទុក", "Waiting orders": "ការបញ្ជាទិញរង់ចាំ", "Shift orders": "ការបញ្ជាទិញក្នុងវេន",
  "View orders": "មើលការបញ្ជាទិញ", "Shift actions": "សកម្មភាពវេន", "End shift": "បញ្ចប់វេន",
  "Waiting numbers": "លេខរង់ចាំ", "View queue": "មើលជួររង់ចាំ", "No waiting orders.": "មិនមានការបញ្ជាទិញរង់ចាំទេ។",
  "Table view": "ទិដ្ឋភាពតុ", occupied: "មានភ្ញៀវ", Occupied: "មានភ្ញៀវ", free: "ទំនេរ", Vacant: "ទំនេរ",
  reserved: "បានកក់", cleaning: "កំពុងសម្អាត", waiting: "រង់ចាំ", preparing: "កំពុងរៀបចំ", ready: "រួចរាល់", served: "បានបម្រើ",
  all: "ទាំងអស់", "No dining tables configured. Stand occupancy from open orders is shown below.": "មិនទាន់កំណត់តុទេ។ ខាងក្រោមជាស្ថានភាពតាមការបញ្ជាទិញ។",
  "Loading tables…": "កំពុងផ្ទុកតុ…", "seats": "កៅអី", Standalone: "ដាច់ដោយឡែក",
  "Start your shift": "ចាប់ផ្តើមវេន", "Opening cash (KHR)": "សាច់ប្រាក់ដើម (រៀល)", "Start shift": "ចាប់ផ្តើមវេន",
  "Current order": "ការបញ្ជាទិញបច្ចុប្បន្ន", Held: "បានផ្អាក", Hold: "ផ្អាក", "Number stand": "លេខតុ", Takeaway: "យកទៅក្រៅ",
  Total: "សរុប", Change: "ប្រាក់អាប់", Payment: "ការទូទាត់", "Cash received (៛)": "សាច់ប្រាក់ទទួល (៛)",
  "Total (KHR)": "សរុប (រៀល)", "Total (USD)": "សរុប (ដុល្លារ)", "Exchange rate (KHR per $1 USD)": "អត្រាប្តូរ (រៀលក្នុង ១ ដុល្លារ)",
  "Confirm money received": "បញ្ជាក់ថាបានទទួលប្រាក់", Close: "បិទ", "Print receipt": "បោះពុម្ពបង្កាន់ដៃ",
  Size: "ទំហំ", Sweetness: "កម្រិតផ្អែម", Milk: "ទឹកដោះគោ", "Add-ons": "គ្រឿងបន្ថែម", Quantity: "ចំនួន", "Item note": "ចំណាំមុខទំនិញ",
  "Add to order": "បន្ថែមទៅការបញ្ជាទិញ", "Tap for options": "ចុចដើម្បីជ្រើសរើស", "Sold out": "អស់ស្តុក",
  "Customer name (optional)": "ឈ្មោះអតិថិជន (មិនចាំបាច់)", "Order note (optional)": "ចំណាំ (មិនចាំបាច់)",
  "Search drink name, Khmer, SKU or barcode…": "ស្វែងរកឈ្មោះភេសជ្ជៈ ឬបាកូដ…", "Less ice, hot...": "ទឹកកកតិច ក្តៅ...",
  "No waiting orders right now.": "មិនមានការបញ្ជាទិញរង់ចាំទេ។", "No orders in this shift yet.": "មិនទាន់មានការបញ្ជាទិញក្នុងវេននេះទេ។",
  Order: "ការបញ្ជាទិញ", Stand: "តុ", Status: "ស្ថានភាព", Notes: "ចំណាំ", Difference: "ភាពខុសគ្នា",
  "Counted cash in drawer (៛)": "សាច់ប្រាក់រាប់បាន (៛)", "Shift Working & Payment Counts": "របាយការណ៍វេន និងការទូទាត់",
  "Orders in shift": "ការបញ្ជាទិញក្នុងវេន", "End shift & save report": "បញ្ចប់វេន និងរក្សារបាយការណ៍",
  "Tap your name and enter your 4-digit PIN": "ចុចឈ្មោះអ្នក ហើយបញ្ចូល PIN ៤ ខ្ទង់",
  "Manage staff & PINs": "គ្រប់គ្រងបុគ្គលិក និង PIN", Done: "រួចរាល់", Back: "ត្រឡប់ក្រោយ",
  "No held orders.": "មិនមានការបញ្ជាទិញដែលបានផ្អាកទេ។", Resume: "បន្ត", Discount: "បញ្ចុះតម្លៃ", Paid: "បានបង់",
  "Cash refunds (voided or refunded sales)": "ប្រាក់សងវិញពីការលក់ដែលបានលុប ឬសងវិញ",
  "Expected cash (opening + cash sales − cash refunds)": "សាច់ប្រាក់រំពឹងទុក (ដើម + ការលក់ជាសាច់ប្រាក់ − ប្រាក់សងវិញ)",
  "Shift in progress": "វេនកំពុងដំណើរការ", "No active shift": "មិនមានវេនសកម្ម",
  "View orders →": "មើលការបញ្ជាទិញ →", "Checkout needs review": "ត្រូវពិនិត្យការទូទាត់", "Check checkout": "ពិនិត្យការទូទាត់",
  "Pay": "បង់ប្រាក់", "Cash": "សាច់ប្រាក់", "Exact": "ប្រាក់គ្រប់ចំនួន",
  "Remove": "លុបចេញ", "Reason": "មូលហេតុ", "Change payment type": "ប្តូរប្រភេទទូទាត់", "Cancel paid order (Owner PIN)": "លុបការបញ្ជាទិញ (PIN ម្ចាស់)",
  "Add new staff member": "បន្ថែមបុគ្គលិកថ្មី", "Staff Permissions": "សិទ្ធិបុគ្គលិក", "Save PIN": "រក្សា PIN",
  "Order note": "ចំណាំការបញ្ជាទិញ", "Indoor": "ខាងក្នុង", "Outdoor": "ខាងក្រៅ", "Upstairs": "ជាន់លើ", "VIP": "VIP",
  "Payment type": "ប្រភេទទូទាត់",
  Cancel: "បោះបង់", "Confirm cancel": "បញ្ជាក់ការបោះបង់", "Start shift now": "ចាប់ផ្តើមវេនឥឡូវនេះ",
  "Shift since": "វេនចាប់ពី", Welcome: "សូមស្វាគមន៍",
  "Back to Admin": "ត្រឡប់ទៅផ្ទាំងគ្រប់គ្រង",
  Account: "គណនី",
};

export function cashierText(text: string, locale: Locale): string {
  return locale === "km" ? KM[text] ?? text : text;
}

export function CashierLanguageSwitch({ locale, onChange }: { locale: Locale; onChange: (locale: Locale) => void }) {
  return <div className="cashierLanguageSwitch" role="group" aria-label="Language / ភាសា">
    <button type="button" aria-pressed={locale === "en"} onClick={() => onChange("en")}>EN</button>
    <button type="button" aria-pressed={locale === "km"} onClick={() => onChange("km")}>ខ្មែរ</button>
  </div>;
}
