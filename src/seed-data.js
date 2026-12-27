'use strict';
/**
 * Labelled demo businesses. Seeded only when SEED_DEMO is on (local dev by
 * default, production only if explicitly enabled). They are owned by a
 * system demo owner whose password is a random unusable value, so nobody
 * can log in as the demo owner or edit demo data; visitors can chat with
 * the demo assistants read-only.
 */
const DEMO_BUSINESSES = [
  {
    publicId: 'demo-fitzone-gym',
    name: 'FitZone Gym', type: 'gym',
    description: 'Demo business: a neighbourhood gym with cardio, free weights, group classes and personal training.',
    hours: 'Mon–Sat 5:30 AM–10:00 PM, Sun 7:00 AM–12:00 noon',
    location: 'FitZone Gym, MG Road, Pune (demo address)',
    contact: '+91 98765 43210 (demo number)',
    languages: 'English, Hindi, Hinglish',
    policies: 'Membership can be paused (frozen) for up to 30 days per year with prior notice. Full refund within 7 days of joining; after 7 days fees are non-refundable. One free trial workout for first-time visitors.',
    widgetName: 'FitZone Assistant', widgetGreeting: 'Hi! Ask me about membership, timings or a free trial.', widgetColour: '#6d28d9',
    services: [
      ['Monthly Membership', 1499, 'Full gym access for one month, all equipment and group classes included.'],
      ['Quarterly Membership', 3999, 'Three months of full access. Most popular plan.'],
      ['Annual Membership', 11999, 'Twelve months of full access with one free personal-training session.'],
      ['Personal Training (per month)', 5999, 'One-to-one coaching with custom workout and diet plan.'],
      ['Free Trial Workout', 0, 'One free trial workout for first-time visitors.'],
    ],
    knowledge: [
      ['Membership plans and prices', 'Monthly membership is ₹1,499, Quarterly is ₹3,999 and Annual is ₹11,999. All plans include full equipment access and group classes. The Quarterly plan is the most popular.', 'membership price plans fees kitna monthly quarterly annual charge'],
      ['Free trial', 'Yes, first-time visitors get one free trial workout. Tap Book now and choose Free Trial to reserve your slot.', 'free trial demo try workout pehle'],
      ['Opening hours and timings', 'FitZone Gym is open Monday to Saturday, 5:30 AM to 10:00 PM, and Sunday 7:00 AM to 12:00 noon.', 'timing hours open close kab khulta band sunday'],
      ['Location and address', 'FitZone Gym is on MG Road, Pune (demo address). It is a 5-minute walk from the main bus stop.', 'location address kahan where direction pune'],
      ['Personal training', 'Personal training is available at ₹5,999 per month, with one-to-one coaching, a custom workout plan and a diet plan.', 'personal trainer pt coaching one to one diet'],
      ['Showers and lockers', 'Yes, FitZone Gym has clean showers, changing rooms and lockers for members. Please bring your own towel and lock.', 'shower locker changing nahana towel'],
      ['Membership pause or freeze', 'Yes, you can pause (freeze) your membership for up to 30 days per year. Please inform the front desk in advance.', 'pause freeze hold rokna break travel'],
      ['Refund and cancellation policy', 'You get a full refund if you cancel within 7 days of joining. After 7 days, membership fees are non-refundable.', 'refund paisa wapas cancellation cancel policy'],
      ['Women-only batch', 'Yes, a women-only batch runs from 11:00 AM to 1:00 PM, Monday to Friday, with a female trainer.', 'women ladies female batch timing trainer'],
      ['Guest pass', 'Every member can bring one guest free every month using a guest pass from the front desk.', 'guest friend dost pass saath lana'],
      ['Parking', 'Free two-wheeler parking is available outside the gym and car parking is available in the adjacent lot.', 'parking bike car gaadi scooter'],
      ['Payment methods and EMI', 'We accept UPI, debit and credit cards, and cash. EMI is available on the Annual membership plan.', 'payment upi card cash emi pay fees'],
      ['Diet plan', 'A basic diet chart is free with every membership. A detailed personalised diet plan is included with personal training.', 'diet food khana nutrition chart weight'],
      ['Equipment', 'FitZone has a cardio zone with treadmills and cycles, free weights up to 50 kg, squat racks, machines and a functional training area.', 'equipment machine weights dumbbell treadmill cardio'],
      ['Age limit', 'Members must be at least 14 years old. Members under 18 need a guardian signature on the joining form.', 'age umar limit bacche kids children'],
      ['Group classes', 'Zumba, yoga and HIIT group classes are included in every membership at no extra cost.', 'class zumba yoga hiit group batch included'],
      ['Current offers', 'This month joining is free for new members, and the Annual plan includes one free personal-training session.', 'offer discount deal joining free chhoot'],
      ['Contact', 'You can call or WhatsApp FitZone Gym on +91 98765 43210 (demo number) during opening hours.', 'contact phone number call whatsapp'],
    ],
  },
  {
    publicId: 'demo-spice-route-cafe',
    name: 'Spice Route Café', type: 'restaurant',
    description: 'Demo business: a family café serving North and South Indian favourites, with work-friendly seating.',
    hours: 'Open every day 9:00 AM–11:00 PM, kitchen closes 10:30 PM',
    location: 'Spice Route Café, FC Road, Pune (demo address)',
    contact: '+91 98765 43211 (demo number)',
    languages: 'English, Hindi, Hinglish',
    policies: 'Table bookings are held for 15 minutes past the booked time. Home delivery within 5 km: free above ₹499, otherwise ₹40 delivery fee. Please inform us about allergies before ordering.',
    widgetName: 'Spice Route Assistant', widgetGreeting: 'Hi! Ask me about the menu, Wi-Fi, delivery or table booking.', widgetColour: '#c2410c',
    services: [
      ['Masala Dosa', 149, 'Crispy dosa with spiced potato filling, sambar and chutneys.'],
      ['Paneer Butter Masala', 279, 'Cottage cheese in rich tomato-butter gravy. Serves two.'],
      ['Veg Biryani', 229, 'Fragrant basmati rice with vegetables, served with raita.'],
      ['Jain Thali', 249, 'Complete Jain thali without onion and garlic.'],
      ['Cold Coffee', 129, 'Blended cold coffee with vanilla ice cream.'],
      ['Weekday Lunch Combo', 199, 'Main course, dal, rice, roti and sweet. Weekdays 12–3 PM.'],
    ],
    knowledge: [
      ['Wi-Fi and laptop working', 'Yes, Spice Route Café has free Wi-Fi for customers. Please ask our staff for the password. Charging points and laptop-friendly seating are available, so it is good for working or studying.', 'wifi wi-fi internet password laptop charging work padhai study'],
      ['Menu and prices', 'Popular items: Masala Dosa ₹149, Paneer Butter Masala ₹279, Veg Biryani ₹229, Jain Thali ₹249, Cold Coffee ₹129 and the Weekday Lunch Combo ₹199. Ask for any dish for its exact price.', 'menu price prices kitna rate cost khana dishes'],
      ['Opening hours and timings', 'Spice Route Café is open every day from 9:00 AM to 11:00 PM. The kitchen closes at 10:30 PM.', 'timing hours open close kab sunday'],
      ['Location and address', 'Spice Route Café is on FC Road, Pune (demo address), near the main college gate.', 'location address kahan where direction pune'],
      ['Veg, Jain and vegan options', 'Yes, we have a full vegetarian menu, Jain options without onion and garlic (including a Jain Thali at ₹249), and vegan dishes on request.', 'veg jain vegan vegetarian shakahari onion garlic'],
      ['Home delivery', 'Yes, we deliver within 5 km. Delivery is free on orders above ₹499, otherwise the delivery fee is ₹40. Typical delivery time is 35–45 minutes.', 'delivery home ghar order bhejna fee time'],
      ['Table booking', 'Yes, you can book a table from this chat. We hold booked tables for 15 minutes past the booking time.', 'table book booking reservation reserve seat'],
      ['Parking', 'Two-wheeler parking is available outside the café and car parking is available 100 metres away.', 'parking bike car gaadi scooter'],
      ['Payment methods', 'We accept UPI, debit and credit cards, and cash.', 'payment upi card cash pay bill'],
      ['Group and birthday bookings', 'Yes, we take group bookings for up to 40 people. Birthday decoration can be arranged with one day notice.', 'birthday group party celebration booking decoration'],
      ['Takeaway and parcel', 'Yes, takeaway and parcel orders are available at the counter and on call.', 'takeaway parcel pack le jana take away'],
      ['Allergies', 'Please inform us about allergies before ordering. Most dishes can be prepared nut-free, and gluten-free options are available.', 'allergy allergic nuts gluten peanut'],
      ['Current offers', 'The Weekday Lunch Combo is ₹199 from 12 to 3 PM, and students get 10% off with a valid student ID.', 'offer discount combo deal student chhoot'],
      ['Alcohol', 'No, Spice Route Café is a family café and does not serve alcohol or beer.', 'alcohol beer wine sharab drink'],
      ['Wheelchair accessibility', 'Yes, the café has step-free entry, accessible seating and an accessible washroom.', 'wheelchair accessible disabled ramp entry'],
      ['Pets', 'Pets are welcome in the outdoor seating area. Water bowls are available on request.', 'pet dog kutta allowed outdoor'],
      ['Contact', 'You can call or WhatsApp Spice Route Café on +91 98765 43211 (demo number).', 'contact phone number call whatsapp order'],
    ],
  },
];
module.exports = { DEMO_BUSINESSES };
