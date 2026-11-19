/**
 * Naija MarketHub category taxonomy — data only, no logic.
 * Order here becomes sortOrder (index * 10) within each type.
 */
export type SeedType = 'PRODUCT' | 'SERVICE';

export interface SeedGroup {
  name: string;
  children: string[];
}

export const PRODUCT_GROUPS: SeedGroup[] = [
  {
    name: 'Electronics and Technology',
    children: [
      'Mobile Phones', 'Tablets', 'Laptops and Computers', 'Desktop Computers', 'Televisions',
      'Audio and Speakers', 'Cameras and Photography Equipment', 'Gaming Consoles and Accessories',
      'Computer Accessories', 'Phone Accessories', 'Networking Equipment', 'Printers and Scanners',
      'Smart Watches and Wearables',
    ],
  },
  {
    name: 'Fashion, Clothing and Accessories',
    children: [
      "Men's Clothing", "Women's Clothing", "Children's Clothing", 'Shoes and Footwear',
      'Bags and Handbags', 'Watches', 'Jewellery', 'Sunglasses', 'Belts and Wallets',
      'Traditional and Cultural Wear',
    ],
  },
  {
    name: 'Cosmetics, Beauty and Personal Care',
    children: [
      'Skincare Products', 'Makeup and Cosmetics', 'Haircare Products', 'Wigs and Hair Extensions',
      'Perfumes and Fragrances', "Men's Grooming Products", 'Beauty Tools and Accessories',
      'Nail Care Products', 'Bath and Body Products',
    ],
  },
  {
    name: 'Home, Furniture and Living',
    children: [
      'Living Room Furniture', 'Bedroom Furniture', 'Office Furniture', 'Dining Furniture',
      'Mattresses and Bedding', 'Curtains and Blinds', 'Kitchenware', 'Home Decor',
      'Lighting and Fixtures', 'Storage and Organisers', 'Cleaning Supplies',
    ],
  },
  {
    name: 'Electrical and Household Appliances',
    children: [
      'Refrigerators and Freezers', 'Washing Machines', 'Air Conditioners', 'Fans', 'Generators',
      'Solar Panels and Inverters', 'Microwaves and Ovens', 'Blenders and Food Processors',
      'Electric Cookers', 'Water Heaters', 'Other Household Appliances',
    ],
  },
  {
    name: 'Food, Groceries and Beverages',
    children: [
      'Rice and Grains', 'Cooking Oils', 'Fruits and Vegetables', 'Meat and Poultry',
      'Fish and Seafood', 'Dairy Products', 'Snacks and Confectionery', 'Drinks and Beverages',
      'Packaged Foods', 'Spices and Seasonings', 'Frozen Foods',
    ],
  },
  {
    name: 'Automotive and Vehicle Accessories',
    children: [
      'Car Parts', 'Motorcycle Parts', 'Tyres and Wheels', 'Batteries', 'Car Electronics',
      'Vehicle Accessories', 'Car Care Products', 'Engine Oils and Lubricants',
    ],
  },
  {
    name: 'Building, Construction and Hardware',
    children: [
      'Cement and Concrete Products', 'Roofing Materials', 'Tiles and Flooring', 'Paints and Finishes',
      'Plumbing Materials', 'Electrical Materials', 'Doors and Windows', 'Tools and Equipment',
      'Building Hardware', 'Safety Equipment',
    ],
  },
  {
    name: 'Agriculture and Farm Products',
    children: [
      'Seeds and Seedlings', 'Fertilisers', 'Farm Chemicals', 'Farm Machinery', 'Animal Feeds',
      'Livestock Supplies', 'Agricultural Produce', 'Irrigation Equipment',
    ],
  },
  {
    name: 'Baby, Kids and Toys',
    children: [
      'Baby Clothing', 'Baby Feeding Products', 'Baby Care Products', 'Baby Furniture',
      'Toys and Games', 'School Bags', "Children's Accessories",
    ],
  },
  {
    name: 'Books, Education and Stationery',
    children: [
      'Textbooks', 'Educational Materials', 'Fiction and Non-fiction Books', 'Office Stationery',
      'Writing Materials', 'Art Supplies', 'Educational Toys',
    ],
  },
  {
    name: 'Sports, Fitness and Outdoor',
    children: [
      'Gym Equipment', 'Fitness Accessories', 'Football Equipment', 'Sportswear', 'Bicycles',
      'Camping Equipment', 'Outdoor Accessories',
    ],
  },
  {
    name: 'Health and Medical Supplies',
    children: [
      'Medical Equipment', 'First Aid Supplies', 'Medical Consumables', 'Mobility Aids',
      'Healthcare Accessories', 'Personal Protective Equipment',
    ],
  },
  {
    name: 'Pet Supplies and Animals',
    children: ['Pet Food', 'Pet Accessories', 'Pet Grooming Products', 'Pet Housing', 'Animal Care Supplies'],
  },
  {
    name: 'Industrial and Commercial Equipment',
    children: [
      'Industrial Machinery', 'Generators and Power Equipment', 'Workshop Equipment',
      'Packaging Equipment', 'Commercial Kitchen Equipment', 'Safety and Protective Equipment',
    ],
  },
  {
    name: 'Arts, Crafts and Musical Instruments',
    children: ['Musical Instruments', 'Artworks and Paintings', 'Craft Supplies', 'Handmade Products', 'Musical Accessories'],
  },
  {
    name: 'Travel and Luggage',
    children: ['Suitcases', 'Travel Bags', 'Backpacks', 'Travel Accessories'],
  },
  {
    name: 'Office and Business Supplies',
    children: ['Office Equipment', 'Office Furniture', 'Paper Products', 'Business Machines', 'Packaging Materials'],
  },
];

export const SERVICE_GROUPS: SeedGroup[] = [
  {
    name: 'IT, Technology and Digital Services',
    children: [
      'Website Design and Development', 'Mobile App Development', 'Software Development',
      'IT Support and Maintenance', 'Computer Repairs', 'Networking and Infrastructure',
      'Cybersecurity Services', 'Cloud Computing Services', 'Data Analytics',
      'AI and Automation Services', 'Graphic Design', 'Digital Marketing', 'SEO Services',
      'Social Media Management', 'Content Writing',
    ],
  },
  {
    name: 'Home Repairs and Maintenance',
    children: [
      'Electrical Repairs', 'Plumbing Services', 'Carpentry', 'Painting', 'Roofing Repairs',
      'AC Installation and Repairs', 'Generator Repairs', 'Solar Installation and Repairs',
      'Appliance Repairs', 'General Handyman Services',
    ],
  },
  {
    name: 'Cleaning and Facility Management',
    children: [
      'Residential Cleaning', 'Office Cleaning', 'Industrial Cleaning', 'Deep Cleaning',
      'Fumigation and Pest Control', 'Waste Management', 'Facility Management',
      'Indoor Air Quality Assessment', 'Air Purification and IAQ Management',
      'HVAC Cleaning and Maintenance',
    ],
  },
  {
    name: 'Transport, Logistics and Delivery',
    children: [
      'Courier Services', 'Local Delivery', 'Interstate Transport', 'Moving and Relocation',
      'Truck Hire', 'Car Hire', 'Logistics Management', 'Haulage Services',
    ],
  },
  {
    name: 'Real Estate and Property Services',
    children: [
      'Property Sales', 'Property Rentals', 'Property Management', 'Real Estate Consultancy',
      'Property Valuation', 'Building Inspection', 'Property Maintenance',
    ],
  },
  {
    name: 'Professional and Business Services',
    children: [
      'Accounting and Bookkeeping', 'Tax Consultancy', 'Legal Services', 'Business Consultancy',
      'Business Registration', 'Human Resources Consultancy', 'Recruitment Services',
      'Project Management', 'Administrative Support', 'Corporate Training',
    ],
  },
  {
    name: 'Photography, Media and Events',
    children: [
      'Photography', 'Videography', 'Video Editing', 'Event Planning', 'Event Decoration',
      'Catering', 'DJ Services', 'Sound and Lighting', 'MC Services', 'Printing Services',
    ],
  },
  {
    name: 'Beauty and Personal Services',
    children: [
      'Hairdressing and Barbing', 'Makeup Services', 'Nail Services', 'Spa Services',
      'Massage Services', 'Fashion Design and Tailoring', 'Laundry and Dry Cleaning',
    ],
  },
  {
    name: 'Education and Training',
    children: [
      'Private Tutoring', 'Online Tutoring', 'Professional Training', 'Computer Training',
      'Language Training', 'Music Lessons', 'Vocational Training', 'Examination Preparation',
    ],
  },
  {
    name: 'Healthcare and Wellness Services',
    children: [
      'Home Nursing', 'Medical Consultation', 'Physiotherapy', 'Dental Services',
      'Laboratory Services', 'Nutrition Consultancy', 'Fitness Coaching', 'Wellness Services',
    ],
  },
  {
    name: 'Automotive Services',
    children: [
      'Vehicle Repairs', 'Vehicle Diagnostics', 'Car Wash', 'Auto Electrical Services',
      'Tyre Services', 'Vehicle Towing', 'Vehicle Inspection', 'Car Detailing',
    ],
  },
  {
    name: 'Security Services',
    children: [
      'Private Security', 'CCTV Installation', 'Alarm System Installation',
      'Access Control Systems', 'Security Consultancy',
    ],
  },
  {
    name: 'Agriculture and Environmental Services',
    children: [
      'Farm Management', 'Agricultural Consultancy', 'Landscaping', 'Gardening',
      'Irrigation Installation', 'Environmental Consultancy',
    ],
  },
  {
    name: 'Accommodation and Hospitality',
    children: [
      'Hotel Accommodation', 'Short-let Apartments', 'Guest House Services', 'Restaurant Services',
      'Food Delivery', 'Hospitality Consultancy',
    ],
  },
  {
    name: 'Entertainment and Recreation',
    children: [
      'Live Music', 'Entertainment Booking', 'Sports Coaching', 'Recreational Activities',
      'Game and Equipment Rental',
    ],
  },
  {
    name: 'Personal and Lifestyle Services',
    children: [
      'Personal Shopping', 'Personal Assistance', 'Childcare and Babysitting', 'Home Care',
      'Pet Grooming', 'Errand Services',
    ],
  },
  {
    name: 'Financial and Insurance Services',
    children: [
      'Financial Consultancy', 'Insurance Brokerage', 'Investment Consultancy', 'Loan Advisory',
      'Financial Planning',
    ],
  },
];
