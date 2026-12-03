# মালিকের গাইড (বাংলা)

টার্মিনাল ছাড়া BD Commerce দোকান চালানোর ব্যবহারিক গাইড। ডেভেলপার
কাস্টমাইজেশনের জন্য [`CUSTOMIZE.md`](CUSTOMIZE.md) দেখুন।

## ১. প্রথম ডিপ্লয়

১. GitHub-এ `taxin404/bdcommerce` fork করুন (অথবা Deploy to Cloudflare বোতাম ব্যবহার করুন)।
২. Cloudflare-এ **Workers & Pages → Create → Import a repository** দিয়ে fork থেকে Worker তৈরি করুন।
৩. Build command: `pnpm run build`। Deploy command: `pnpm run deploy`।
৪. প্রথম ডিপ্লয়ের পরে **Worker → Settings → Variables and Secrets**-এ
   `ADMIN_PASSPHRASE` যোগ করুন — অবশ্যই **Secret** টাইপ, ১৬+ র‍্যান্ডম অক্ষর।
৫. `https://<আপনার-worker>/admin` খুলে সাইন ইন করুন এবং setup wizard শেষ করুন।

প্রথম ডিপ্লয়েই config থেকে D1 ও R2 তৈরি হয়। কোনো resource ID কপি করতে হয় না।

## ২. Setup wizard

দোকানের নাম, লোগো, থিম, ফোন/ইমেইল/ঠিকানা, বিকাশ/নগদ নম্বর, ডেলিভারি জোন ও ফি,
এবং প্রথম ক্যাটাগরি দিন। পরে **Admin → Settings** থেকে সব বদলানো যাবে। Business
preset দিয়ে ডেমো ক্যাটাগরি/পণ্য যোগ করা যায়; অপ্রয়োজনীয়গুলো মুছে দিন।

## ৩. Admin পরিচিতি

- **Dashboard:** আজ/এই সপ্তাহের অর্ডার, বাকি কাজ, gross revenue, শুধু paid cash,
  এবং কম স্টক।
- **Products:** পণ্য, variant, SKU, স্টক, দাম, ছবি, featured, draft/active/archived।
- **Categories:** parent/child ক্যাটাগরি ও ক্রম।
- **Orders:** ফিল্টার, অর্ডার খোলা, pending → confirmed → shipped → delivered,
  cancel/return (স্টক ফেরে ও কুপন ছাড়ে), invoice/packing slip, phone block/flag,
  Steadfast (যদি থাকে), wallet payment verify।
- **Coupons:** percent/fixed, minimum subtotal, ব্যবহারের সীমা, তারিখ, active।
- **Blocklist:** ব্লকড/ফ্ল্যাগড ফোন।
- **Settings:** ব্যবসা, থিম, ছবি, ডেলিভারি, পেমেন্ট, অ্যাকাউন্ট, fraud, tracking,
  যোগাযোগ, সোশ্যাল, পলিসি পেজ।

## ৪. অর্ডার নেওয়া

গ্রাহক guest checkout-এ নাম, ফোন ও সম্পূর্ণ ঠিকানা দেয়। সার্ভারই দাম, স্টক,
ডেলিভারি ফি ও কুপন হিসাব করে; ক্লায়েন্টের দাম উপেক্ষা করা হয়। ডিফল্ট COD।
বিকাশ/নগদ পেমেন্ট **pending verification** থাকে; আপনি wallet app-এ মিলিয়ে
Verify/Reject করবেন।

Wallet যাচাই: sender নম্বর, TrxID ও amount মিলিয়ে Verify/Reject দিন। একই TrxID
দুই অর্ডারে ব্যবহার করা যায় না। Reject হওয়া পেমেন্ট সঠিক তথ্য এলে re-verify করা যায়।

ডেটাবেস unavailable হলে checkout-এ Messenger/WhatsApp/ফোন fallback দেখায়; অর্ডার
স্বয়ংক্রিয়ভাবে তৈরি হয় না।

## ৫. ডেলিভারি ও কুরিয়ার

**Settings**-এ zone ও fee দিন। প্রতিটি জেলা একটি zone-এ map হয়; না থাকলে fallback।
অর্ডারের সময়ের fee অর্ডারে সেভ থাকে, পরে বদলায় না।

Steadfast ঐচ্ছিক। `STEADFAST_API_KEY` ও `STEADFAST_SECRET_KEY` Worker secret
হিসেবে দিলে confirmed অর্ডারে courier panel দেখায়। Courier fail করলে storefront
বন্ধ হয় না। লাইভ ব্যবহারের আগে আসল credentials দিয়ে যাচাই করুন।

## ৬. ঐচ্ছিক UddoktaPay

UddoktaPay ডিফল্টে বন্ধ।

১. UddoktaPay panel-এ API key তৈরি করুন।
২. Worker secret `UDDOKTAPAY_API_KEY` যোগ করুন।
৩. **Settings → Payments → UddoktaPay**-এ panel URL দিয়ে চালু করুন।
৪. লাইভ করার আগে sandbox পেমেন্ট টেস্ট করুন।

গ্রাহক gateway-তে যাবে; সার্ভার invoice, amount ও order number মিলিয়ে দেখার পরেই
অর্ডার paid হবে। পরিত্যক্ত gateway অর্ডারের স্টক আপনি cancel না করা পর্যন্ত আটকে
থাকে, তাই পুরনো pending অর্ডার cancel করুন।

## ৭. ঐচ্ছিক কাস্টমার অ্যাকাউন্ট

অ্যাকাউন্ট ডিফল্টে বন্ধ; guest checkout সবসময় থাকবে।

- **Google:** [`ACCOUNTS.md`](ACCOUNTS.md) অনুসরণ করুন; Settings-এ OAuth client ID
  দিন এবং `GOOGLE_CLIENT_SECRET` Worker secret দিন।
- **Email magic link:** verified Resend sender ও `RESEND_API_KEY` লাগবে।
  Resend-এর `onboarding@resend.dev` শুধু Resend account owner-কে mail পাঠায়;
  আসল গ্রাহকদের জন্য domain verify করুন।
- গ্রাহক নিজের অর্ডার ও সংরক্ষিত ঠিকানা দেখতে পারে। পুরনো অর্ডার link করতে
  order number + checkout-এর ফোন লাগে; শুধু ফোন দিয়ে কখনো link হয় না।

## ৮. ছবি, ডোমেইন ও cache

- Product editor-এ ছবি upload করুন; ব্রাউজার thumb/md/full WebP বানায়।
- Production-এ Settings-এ **Image address** দিয়ে public R2/custom image domain
  দিন; এতে ছবির request Worker-এ আসে না। r2.dev শুধু টেস্টের জন্য।
- Shared page cache-এর জন্য Cloudflare-এ custom domain যোগ করুন। `*.workers.dev`-এ
  ছোট in-isolate memory cache চলে।
- Static asset ও public R2 ছবি Worker request হিসেবে গণ্য হয় না। Cached HTML
  দেখাতেও Worker চলে, তাই request count কমে না।

## ৯. ফ্রি টিয়ার সীমা

ফ্রি প্ল্যানের সীমা পুরো Cloudflare account-এর জন্য (শুধু একটি shop-এর জন্য নয়):

- দিনে ১,০০,০০০ Worker request, প্রায় ১০ ms CPU/request।
- D1: দিনে ৫০ লাখ row read, ১,০০,০০০ row write।
- R2-এর জন্য payment method চাইতে পারে।

আমাদের measured load test: ৪০,৯৬৮ Worker request, ২,৩০,২৬০ D1 row read,
১,৮০০ row write (mixed browse/spike/checkout)। বিস্তারিত
[`loadtest/README.md`](../loadtest/README.md) ও `doc/DECISIONS.md`-এ। সাধারণ
১,০০০ ভিজিটরের দিন সীমার অনেক নিচে; ৫,০০০ ভিজিটরে Worker request প্রায় অর্ধেক
হতে পারে।

সীমা শেষ হলে দোকান friendly error/degraded page দেখাবে; বাংলাদেশ সময় সকাল ৬টা
(00:00 UTC) পর্যন্ত অপেক্ষা করুন, অথবা **Workers Paid** (মাসে প্রায় $5) নিন।
Cloudflare → Workers & Pages → Worker → Metrics এবং D1 → Metrics-এ আসল সংখ্যা দেখুন।

## ১০. ব্যাকআপ

- **D1:** Cloudflare D1 → database → **Export** (বা Time Travel)। Cloudflare-এর
  বাইরেও একটি copy রাখুন।
- **R2:** product/brand object অন্য bucket বা local-এ `rclone`/dashboard দিয়ে copy করুন।
- **Config:** fork-এ `site.config.ts` এবং settings-এর copy রাখুন।
- Template update-এর আগে D1/R2 backup নিন, তারপর **Sync fork → Update branch**।
  Conflict সাধারণত আপনার নিজের বদলানো ফাইলেই হবে।

## ১১. পরিবর্তনের পরে smoke test

১. `/`, `/shop`, একটি product খুলুন; bn/en বদলান।
২. Cart-এ যোগ করুন; quantity বদলান; refresh করে দেখুন cart আছে।
৩. COD অর্ডার দিন; stock কমা ও confirmation দেখুন।
৪. bKash অর্ডার দিন; pending দেখুন, admin-এ verify/reject করুন।
৫. `/track`-এ order number + phone দিন।
৬. ছবি upload/replace করে দেখুন।
৭. `/sitemap.xml`, `/robots.txt`, product share preview দেখুন।
৮. Accounts চালু থাকলে: sign in, address save, order claim, sign out।
৯. UddoktaPay চালু থাকলে: sandbox pay, return, paid হওয়া; ভুল callback টেস্ট।
১০. `/api/health` ও Worker/D1 metrics দেখুন।

## ১২. স্ক্রিন-রিডার ও কীবোর্ড চেকলিস্ট

লঞ্চের আগে NVDA, VoiceOver বা TalkBack দিয়ে এবং শুধু কীবোর্ড দিয়ে দোকানটি চালিয়ে দেখুন:

- Header, search, product card, variant, cart, checkout ও admin form-এ Tab করুন।
  Focus সবসময় দেখা যাবে এবং আটকে যাবে না।
- পণ্যের নাম, দাম, স্টক ও form error announce হয়; mini-cart ও tracking/order result
  live region ব্যবহার করে।
- Add-to-cart ও ভাষা পরিবর্তন announce হয়; ছবির alt ঠিক আছে বা decorative।
- Checkout error announce হয় এবং প্রথম ভুল field-এ focus যায়।
- থিমে colour contrast ঠিক আছে; স্টক/পেমেন্ট অবস্থা শুধু রঙের উপর নির্ভর করে না।
- ২০০% zoom-এ admin order/product/settings ব্যবহারযোগ্য।

স্বয়ংক্রিয় ৩৭৫ px Chromium টেস্ট আসল স্ক্রিন-রিডার টেস্টের বিকল্প নয়।

## ১৩. সমস্যা ও সমাধান

| সমস্যা | সমাধান |
|---|---|
| Admin login “not configured” | `ADMIN_PASSPHRASE` runtime secret হিসেবে দিন, build variable নয় |
| প্রথম deploy-এ database fail | Deploy command `pnpm run deploy` হতে হবে |
| ছবি ভাঙা | image address দেখুন; `/img/...` fallback বা public R2 URL |
| Customer rate-limit | Settings-এ per-network limit বাড়ান; carrier IP share হয় |
| Wallet payment verify হয় না | sender, TrxID, amount মিলিয়ে Re-check payment |
| Google login fail | Redirect URI ঠিক `/api/account/google/callback`; app In production |
| Magic link আসে না | Resend key/sender; test sender শুধু account owner-কে mail পাঠায় |
| Quota শেষ | সকাল ৬টা পর্যন্ত অপেক্ষা বা Workers Paid |

আরও: [`CUSTOMIZE.md`](CUSTOMIZE.md), [`ACCOUNTS.md`](ACCOUNTS.md),
[`../README.md`](../README.md), [`ROADMAP.md`](ROADMAP.md)।
