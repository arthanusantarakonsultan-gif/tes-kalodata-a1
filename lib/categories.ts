/**
 * Taksonomi kategori dinamis Katalis — 28 kategori utama TikTok Shop Indonesia.
 *
 * Aturan:
 * - Nama kanonik memakai bahasa Inggris persis seperti TikTok Shop.
 * - Alias Indonesia dipakai untuk pencocokan input admin.
 * - ID stabil (dibangun dari slug) + unik pada (parent_id, slug).
 * - Seed idempoten: tidak menimpa hasil edit admin.
 */

export type CategorySource = 'seed' | 'admin' | 'auto';

export const REVIEW_CATEGORY_LABEL = 'Perlu Tinjau';
export const MAX_AUTO_CATEGORIES_PER_BATCH = 20;
export const MAX_CATEGORY_NAME_LENGTH = 60;

interface SeedSubInput {
  name: string;
  aliases?: string[];
}

interface SeedMainInput {
  name: string;
  aliases?: string[];
  visualKey: string;
  subs: SeedSubInput[];
}

const TAXONOMY: SeedMainInput[] = [
  {
    name: "Womenswear & Underwear",
    aliases: [
      'womenswear',
      "women's wear",
      'pakaian wanita',
      'busana wanita',
      'fashion wanita',
      'wanita',
    ],
    visualKey: 'video_hijab',
    subs: [
      { name: "Women's Underwear", aliases: ['underwear', 'pakaian dalam', 'lingerie', 'bra', 'panties'] },
      { name: "Women's Suits & Sets", aliases: ['suits', 'sets', 'setelan wanita', 'co-ord'] },
      { name: "Women's Dresses", aliases: ['dress', 'dresses', 'gaun', 'maxi dress'] },
      { name: "Women's Tops", aliases: ['tops', 'atasan', 'blouse', 'kaos', 't-shirt', 'crop top'] },
      { name: "Women's Sleepwear & Loungewear", aliases: ['sleepwear', 'loungewear', 'piama', 'pajamas'] },
      { name: "Women's Bottoms", aliases: ['bottoms', 'celana', 'rok', 'pants', 'skirt'] },
      { name: "Women's Special Clothing", aliases: ['special clothing', 'busana khusus', 'kebaya'] },
    ],
  },
  {
    name: 'Phones & Electronics',
    aliases: [
      'electronics',
      'elektronik',
      'gadget',
      'hp',
      'handphone',
      'ponsel',
      'phone',
      'mobile',
      'elektronik & gadget',
    ],
    visualKey: 'earbuds_case',
    subs: [
      { name: 'Mobile Phone Accessories', aliases: ['aksesoris hp', 'casing', 'case hp', 'charger', 'powerbank'] },
      { name: 'Audio & Video', aliases: ['audio', 'speaker', 'earbuds', 'tws', 'headset'] },
      { name: 'Smart & Wearable Devices', aliases: ['smartwatch', 'wearable', 'smart watch', 'jam pintar'] },
      { name: 'Cameras & Photography', aliases: ['camera', 'kamera', 'photography'] },
      { name: 'Universal Accessories', aliases: ['universal accessories', 'aksesoris universal'] },
      { name: 'Gaming & Consoles', aliases: ['gaming', 'console', 'konsol', 'joystick'] },
      { name: 'Phones & Tablets', aliases: ['smartphone', 'tablet', 'iphone', 'android'] },
      { name: 'Tablet & Computer Accessories', aliases: ['tablet accessories', 'aksesoris tablet'] },
      { name: 'Refurbished Electronics', aliases: ['refurbished', 'elektronik refurbished'] },
      { name: 'Education Devices', aliases: ['education devices', 'perangkat edukasi'] },
    ],
  },
  {
    name: 'Fashion Accessories',
    aliases: ['fashion accessories', 'aksesoris fashion', 'aksesoris'],
    visualKey: 'video_linen',
    subs: [
      { name: 'Eyewear', aliases: ['kacamata', 'glasses', 'sunglasses'] },
      { name: 'Hair Accessories', aliases: ['aksesoris rambut', 'hairpin', 'bandana'] },
      { name: 'Costume Jewelry & Accessories', aliases: ['costume jewelry', 'perhiasan fashion'] },
      { name: 'Hair Extensions & Wigs', aliases: ['hair extension', 'wig', 'sambungan rambut'] },
      { name: 'Clothes Accessories', aliases: ['clothes accessories', 'aksesoris pakaian'] },
      { name: 'Fashion Watches & Accessories', aliases: ['watches', 'jam tangan', 'watch'] },
      { name: 'Dressmaking Fabrics', aliases: ['fabrics', 'kain', 'bahan dress'] },
      { name: 'Wedding Accessories', aliases: ['wedding', 'pernikahan', 'aksesoris pengantin'] },
    ],
  },
  {
    name: 'Menswear & Underwear',
    aliases: ['menswear', "men's wear", 'pakaian pria', 'busana pria', 'fashion pria', 'pria'],
    visualKey: 'video_linen',
    subs: [
      { name: "Men's Tops", aliases: ['kaos pria', 'kemeja', 'shirt', 'polo', 'atasan pria'] },
      { name: "Men's Bottoms", aliases: ['celana pria', 'pants', 'shorts'] },
      { name: "Men's Suits & Sets", aliases: ['jas', 'suit', 'setelan pria'] },
      { name: "Men's Underwear & Socks", aliases: ['underwear', 'pakaian dalam', 'kaus kaki', 'socks'] },
      { name: "Men's Sleepwear & Loungewear", aliases: ['sleepwear', 'piama', 'pajamas'] },
      { name: "Men's Special Occasion Clothing", aliases: ['special occasion', 'busana formal pria'] },
    ],
  },
  {
    name: 'Home Supplies',
    aliases: [
      'home & living',
      'home and living',
      'home',
      'perlengkapan rumah',
      'peralatan rumah tangga',
      'rumah tangga',
      'kebutuhan rumah',
    ],
    visualKey: 'air_purifier',
    subs: [
      { name: 'Home Care Supplies', aliases: ['home care', 'pembersih', 'cleaning', 'detergent'] },
      { name: 'Bathroom Supplies', aliases: ['bathroom', 'kamar mandi', 'perlengkapan mandi'] },
      { name: 'Home Organizers', aliases: ['organizer', 'rak', 'storage', 'penyimpanan'] },
      { name: 'Home Decor', aliases: ['home decor', 'dekorasi rumah', 'dekorasi', 'ornamen'] },
      { name: 'Festive & Party Supplies', aliases: ['party', 'festival', 'perayaan', 'dekorasi pesta'] },
      { name: 'Laundry Tools & Accessories', aliases: ['laundry', 'pakaian', 'setrika', 'cucian'] },
      { name: 'Miscellaneous Home', aliases: ['misc home', 'lainnya rumah'] },
    ],
  },
  {
    name: 'Beauty & Personal Care',
    aliases: [
      'beauty',
      'beauty & skincare',
      'beauty and skincare',
      'kecantikan',
      'skincare',
      'perawatan kecantikan',
      'kosmetik',
      'makeup',
    ],
    visualKey: 'video_serum',
    subs: [
      { name: 'Hand & Foot Care', aliases: ['hand care', 'foot care', 'perawatan tangan', 'perawatan kaki'] },
      { name: 'Eye & Ear Care', aliases: ['eye care', 'ear care', 'perawatan mata'] },
      { name: 'Personal Care Appliances', aliases: ['personal care', 'alat perawatan'] },
      { name: 'Makeup', aliases: ['make up', 'kosmetik', 'foundation', 'lipstick'] },
      { name: 'Skincare', aliases: ['skin care', 'perawatan kulit', 'perawatan wajah', 'face care'] },
      { name: 'Haircare & Styling', aliases: ['haircare', 'hair care', 'perawatan rambut', 'shampoo'] },
      { name: 'Nasal & Oral Care', aliases: ['oral care', 'perawatan gigi', 'nasal'] },
      { name: 'Bath & Body Care', aliases: ['bath & body', 'body care', 'perawatan tubuh'] },
      { name: 'Fragrance', aliases: ['parfum', 'perfume', 'fragrance'] },
      { name: 'Special Personal Care', aliases: ['special care', 'perawatan khusus'] },
      { name: "Men's Care", aliases: ['men care', 'perawatan pria'] },
      { name: 'Feminine Care', aliases: ['feminine', 'pembalut', 'perawatan wanita'] },
    ],
  },
  {
    name: 'Shoes',
    aliases: ['sepatu', 'footwear', 'alas kaki', 'sandal'],
    visualKey: 'video_linen',
    subs: [
      { name: 'Shoe Accessories', aliases: ['aksesoris sepatu', 'shoe care'] },
      { name: "Women's Shoes", aliases: ['sepatu wanita', 'heels', 'flat shoes', 'sneakers wanita'] },
      { name: "Men's Shoes", aliases: ['sepatu pria', 'boots', 'formal shoes'] },
    ],
  },
  {
    name: 'Sports & Outdoor',
    aliases: ['sports', 'olahraga', 'outdoor', 'sports and outdoor', 'olahraga & outdoor'],
    visualKey: 'video_yoga',
    subs: [
      { name: 'Sports & Outdoor Accessories', aliases: ['sports accessories', 'aksesoris olahraga'] },
      { name: 'Sport & Outdoor Clothing', aliases: ['sport clothing', 'baju olahraga', 'sportswear'] },
      { name: 'Fitness', aliases: ['gym', 'fitness', 'yoga', 'olahraga'] },
      { name: 'Swimwear, Surfwear & Wetsuits', aliases: ['swimwear', 'baju renang', 'surfing'] },
      { name: 'Sports Footwear', aliases: ['sepatu olahraga', 'running shoes'] },
      { name: 'Camping & Hiking', aliases: ['camping', 'hiking', 'tenda', 'gunung'] },
      { name: 'Ball Sports', aliases: ['bola', 'football', 'basketball', 'volley'] },
      { name: 'Water Sports', aliases: ['water sports', 'renang', 'selam'] },
      { name: 'Leisure & Outdoor Recreation Equipment', aliases: ['leisure', 'recreation'] },
      { name: 'Winter Sports', aliases: ['winter sports', 'ski'] },
      { name: 'Fan Shop', aliases: ['fan shop', 'merchandise'] },
      { name: 'Lawn Games', aliases: ['lawn games', 'permainan halaman'] },
    ],
  },
  {
    name: 'Luggage & Bags',
    aliases: ['bags', 'tas', 'luggage', 'tas & koper', 'koper'],
    visualKey: 'video_hijab',
    subs: [
      { name: "Women's Bags", aliases: ['tas wanita', 'handbag', 'tote bag', 'sling bag'] },
      { name: "Men's Bags", aliases: ['tas pria', 'backpack pria'] },
      { name: 'Functional Bags', aliases: ['functional bag', 'tas fungsional'] },
      { name: 'Luggage & Travel Bags', aliases: ['koper', 'travel bag', 'tas travel'] },
      { name: 'Bag Accessories', aliases: ['aksesoris tas', 'bag accessories'] },
    ],
  },
  {
    name: 'Toys & Hobbies',
    aliases: ['toys', 'mainan', 'hobi', 'toys and hobbies', 'mainan & hobi'],
    visualKey: 'video_baby',
    subs: [
      { name: 'Classic & Novelty Toys', aliases: ['classic toys', 'mainan klasik', 'novelty'] },
      { name: 'Dolls & Stuffed Toys', aliases: ['boneka', 'doll', 'stuffed toys', 'plush'] },
      { name: 'Games & Puzzles', aliases: ['puzzle', 'board game', 'games', 'lego'] },
      { name: 'Sports & Outdoor Play', aliases: ['outdoor play', 'permainan luar ruang'] },
      { name: 'Educational Toys', aliases: ['educational', 'mainan edukasi'] },
      { name: 'DIY', aliases: ['diy', 'kerajinan', 'craft'] },
      { name: 'Electric & Remote Control Toys', aliases: ['remote control', 'RC', 'mainan remot'] },
      { name: 'Musical Instruments & Accessories', aliases: ['musik', 'instrument', 'alat musik'] },
    ],
  },
  {
    name: 'Automotive & Motorcycle',
    aliases: ['automotive', 'otomotif', 'mobil', 'motor', 'otomotif & motor'],
    visualKey: 'earbuds_case',
    subs: [
      { name: 'Car Interior Accessories', aliases: ['interior mobil', 'aksesoris mobil'] },
      { name: 'Car Washing & Maintenance', aliases: ['car wash', 'cuci mobil', 'perawatan mobil'] },
      { name: 'Car Repair Tools', aliases: ['car repair', 'alat perbaikan mobil'] },
      { name: 'Car Electronics', aliases: ['car electronics', 'elektronik mobil'] },
      { name: 'Car Lights', aliases: ['lampu mobil', 'car lights'] },
      { name: 'Car Exterior Accessories', aliases: ['eksterior mobil', 'aksesoris luar'] },
      { name: 'Motorcycle Accessories', aliases: ['aksesoris motor', 'helm', 'motorcycle'] },
      { name: 'Quads, Motorhomes & Boats', aliases: ['boat', 'motorhome', 'quad'] },
      { name: 'Auto Replacement Parts', aliases: ['spare part', 'replacement parts'] },
      { name: 'Motorcycle Parts', aliases: ['spare part motor', 'motorcycle parts'] },
    ],
  },
  {
    name: "Kids' Fashion",
    aliases: ['kids fashion', 'fashion anak', 'pakaian anak', 'anak'],
    visualKey: 'video_baby',
    subs: [
      { name: "Girls' Footwear", aliases: ['sepatu anak perempuan', 'girls shoes'] },
      { name: "Boys' Footwear", aliases: ['sepatu anak laki-laki', 'boys shoes'] },
      { name: "Girls' Clothes", aliases: ['baju anak perempuan', 'girls clothes', 'dress anak'] },
      { name: "Kids' Fashion Accessories", aliases: ['aksesoris anak', 'kids accessories'] },
      { name: "Boys' Clothes", aliases: ['baju anak laki-laki', 'boys clothes'] },
    ],
  },
  {
    name: 'Kitchenware',
    aliases: ['kitchenware', 'peralatan dapur', 'dapur', 'kitchen'],
    visualKey: 'tumbler',
    subs: [
      { name: 'Drinkware', aliases: ['tumbler', 'botol minum', 'gelas', 'bottle'] },
      { name: 'Kitchen Utensils & Gadgets', aliases: ['utensils', 'alat dapur', 'gadgets'] },
      { name: 'Bakeware', aliases: ['bakeware', 'alat panggang', 'loaf'] },
      { name: 'Kitchen Knives', aliases: ['knife', 'pisau'] },
      { name: 'Cookware', aliases: ['panci', 'wajan', 'cookware', 'pan'] },
      { name: 'Bar & Wine Utensils', aliases: ['bar', 'wine', 'wine utensils'] },
      { name: 'Cutlery & Tableware', aliases: ['cutlery', 'sendok', 'tableware'] },
      { name: 'Barbecue', aliases: ['bbq', 'barbecue', 'panggangan'] },
      { name: 'Tea & Coffeeware', aliases: ['tea', 'coffee', 'teh', 'kopi'] },
    ],
  },
  {
    name: 'Computers & Office Equipment',
    aliases: ['computers', 'komputer', 'office', 'kantor', 'laptop', 'komputer & kantor'],
    visualKey: 'earbuds_case',
    subs: [
      { name: 'Office Stationery & Supplies', aliases: ['stationery', 'alat tulis', 'pulpen'] },
      { name: 'Data Storage & Software', aliases: ['storage', 'flashdisk', 'software'] },
      { name: 'Computer Accessories', aliases: ['aksesoris komputer', 'keyboard', 'mouse'] },
      { name: 'Office Equipment', aliases: ['office equipment', 'peralatan kantor', 'printer'] },
      { name: 'Desktop & Laptop Components', aliases: ['components', 'ram', 'ssd'] },
      { name: 'Network Components', aliases: ['network', 'router', 'jaringan'] },
      { name: 'Desktop Computers, Laptops & Tablets', aliases: ['desktop', 'laptop', 'notebook'] },
    ],
  },
  {
    name: 'Baby & Maternity',
    aliases: [
      'mother & baby',
      'mother and baby',
      'ibu & bayi',
      'ibu dan bayi',
      'bayi',
      'maternity',
      'kebutuhan bayi',
    ],
    visualKey: 'video_baby',
    subs: [
      { name: 'Baby Care & Health', aliases: ['baby care', 'perawatan bayi', 'minyak telon'] },
      { name: 'Baby Clothing & Shoes', aliases: ['baju bayi', 'baby clothing', 'popok'] },
      { name: 'Baby Furniture', aliases: ['baby furniture', 'perabot bayi'] },
      { name: 'Maternity Supplies', aliases: ['maternity', 'ibu hamil'] },
      { name: 'Baby Toys', aliases: ['mainan bayi', 'baby toys'] },
      { name: 'Baby Safety', aliases: ['baby safety', 'keamanan bayi'] },
      { name: 'Baby Travel Gear', aliases: ['stroller', 'baby travel', 'kereta bayi'] },
      { name: 'Baby Fashion Accessories', aliases: ['aksesoris bayi', 'baby accessories'] },
      { name: 'Nursing & Feeding', aliases: ['nursing', 'breastfeeding', 'botol susu', 'feeding'] },
    ],
  },
  {
    name: 'Tools & Hardware',
    aliases: ['tools', 'hardware', 'perkakas', 'alat', 'perkakas & perangkat keras'],
    visualKey: 'air_purifier',
    subs: [
      { name: 'Measuring Tools', aliases: ['measuring', 'meteran', 'pengukur'] },
      { name: 'Power Tools', aliases: ['drill', 'bor', 'power tools'] },
      { name: 'Garden Tools', aliases: ['garden tools', 'alat berkebun'] },
      { name: 'Hardware', aliases: ['hardware', 'perangkat keras'] },
      { name: 'Soldering Equipment', aliases: ['solder', 'soldering'] },
      { name: 'Hand Tools', aliases: ['hand tools', 'obeng', 'tang'] },
      { name: 'Pumps & Plumbing', aliases: ['pump', 'pompa', 'plumbing'] },
      { name: 'Tool Organizers', aliases: ['tool organizer', 'kotak perkakas'] },
    ],
  },
  {
    name: 'Textiles & Soft Furnishings',
    aliases: ['textiles', 'tekstil', 'kain', 'soft furnishings', 'tekstil & furnishing'],
    visualKey: 'video_hijab',
    subs: [
      { name: 'Bedding and Linens', aliases: ['bedding', 'sprei', 'bed cover', 'linen'] },
      { name: 'Household Textiles', aliases: ['household textiles', 'tekstil rumah'] },
      { name: 'Fabrics & Sewing Supplies', aliases: ['fabrics', 'kain', 'sewing', 'jahit'] },
    ],
  },
  {
    name: 'Pet Supplies',
    aliases: ['pet supplies', 'hewan peliharaan', 'pet', 'hewan'],
    visualKey: 'video_baby',
    subs: [
      { name: 'Dog & Cat Grooming', aliases: ['grooming', 'perawatan hewan'] },
      { name: 'Dog & Cat Litter', aliases: ['litter', 'pasir kucing'] },
      { name: 'Dog & Cat Accessories', aliases: ['aksesoris hewan', 'kalung', 'leash'] },
      { name: 'Fish & Aquatic Supplies', aliases: ['fish', 'aquatic', 'ikan', 'aquarium'] },
      { name: 'Dog & Cat Healthcare', aliases: ['pet healthcare', 'vitamin hewan'] },
      { name: 'Small Animal Supplies', aliases: ['small animal', 'hewan kecil'] },
      { name: 'Dog & Cat Clothing', aliases: ['pet clothing', 'baju hewan'] },
      { name: 'Farm Animal & Poultry Supplies', aliases: ['farm', 'poultry', 'ternak'] },
      { name: 'Dog & Cat Food', aliases: ['makanan kucing', 'makanan anjing', 'cat food', 'dog food'] },
      { name: 'Dog & Cat Furniture', aliases: ['pet furniture', 'rumah kucing'] },
      { name: 'Bird Supplies', aliases: ['bird', 'burung'] },
      { name: 'Reptile & Amphibian Supplies', aliases: ['reptile', 'reptil'] },
    ],
  },
  {
    name: 'Home Improvement',
    aliases: ['home improvement', 'perbaikan rumah', 'renovasi', 'perbaikan & renovasi rumah'],
    visualKey: 'air_purifier',
    subs: [
      { name: 'Bathroom Fixtures', aliases: ['bathroom fixtures', 'perlengkapan mandi'] },
      { name: 'Garden Supplies', aliases: ['garden', 'kebun', 'tanaman'] },
      { name: 'Lights & Lighting', aliases: ['lampu', 'lighting', 'led'] },
      { name: 'Building Supplies', aliases: ['building', 'bahan bangunan'] },
      { name: 'Kitchen Fixtures', aliases: ['kitchen fixtures', 'perlengkapan dapur'] },
      { name: 'Electrical Equipment & Supplies', aliases: ['electrical', 'listrik', 'kabel'] },
      { name: 'Security & Safety', aliases: ['security', 'keamanan', 'cctv'] },
      { name: 'Smart Home Systems', aliases: ['smart home', 'rumah pintar'] },
      { name: 'Solar & Wind Power', aliases: ['solar', 'panel surya', 'wind power'] },
    ],
  },
  {
    name: 'Food & Beverages',
    aliases: [
      'food',
      'food & beverage',
      'food and beverage',
      'makanan',
      'minuman',
      'makanan & minuman',
    ],
    visualKey: 'matcha_pouch',
    subs: [
      { name: 'Pantry Food', aliases: ['pantry', 'bahan makanan', 'bumbu'] },
      { name: 'Drinks', aliases: ['minuman', 'drink', 'kopi', 'coffee', 'tea', 'teh', 'juice'] },
      { name: 'Snacks', aliases: ['snack', 'camilan', 'keripik', 'kerupuk', 'biskuit'] },
      { name: 'Staples & Cooking Essentials', aliases: ['staples', 'beras', 'minyak goreng', 'gula'] },
      { name: 'Baking', aliases: ['baking', 'panggang', 'baking ingredients'] },
      { name: 'Milk & Dairy', aliases: ['milk', 'susu', 'dairy', 'keju', 'yogurt'] },
      { name: 'Fresh & Frozen Food', aliases: ['fresh food', 'frozen', 'segel', 'beku'] },
      { name: 'Beer, Wine & Spirits', aliases: ['beer', 'wine', 'spirits', 'alkohol'] },
    ],
  },
  {
    name: 'Muslim Fashion',
    aliases: ['muslim fashion', 'fashion muslim', 'busana muslim', 'pakaian muslim', 'muslim'],
    visualKey: 'video_hijab',
    subs: [
      { name: 'Hijabs', aliases: ['hijab', 'kerudung', 'jilbab', 'pashmina', 'voal'] },
      { name: "Women's Islamic Clothing", aliases: ['gamis', 'abaya', 'tunik', 'baju muslim', 'busana muslim'] },
      { name: "Men's Islamic Clothing", aliases: ['baju koko', 'koko', 'sarung', 'baju muslim pria'] },
      { name: 'Islamic Accessories', aliases: ['islamic accessories', 'aksesoris islami'] },
      { name: 'Prayer Attire & Equipment', aliases: ['mukena', 'sajadah', 'prayer equipment', 'perlengkapan sholat'] },
      { name: 'Islamic Sportswear', aliases: ['sportswear muslim', 'baju renang muslim'] },
      { name: 'Outerwear', aliases: ['outer', 'cardigan', 'jas'] },
      { name: "Kids' Islamic Clothing", aliases: ['baju muslim anak', 'kids islamic'] },
      { name: 'Umroh Equipment', aliases: ['umroh', 'haji', 'perlengkapan umroh'] },
    ],
  },
  {
    name: 'Books, Magazines & Audio',
    aliases: ['books', 'buku', 'majalah', 'books & magazines', 'buku & majalah'],
    visualKey: 'video_serum',
    subs: [
      { name: 'Humanities & Social Sciences', aliases: ['humanities', 'social sciences'] },
      { name: 'Lifestyle & Hobbies', aliases: ['lifestyle', 'hobbies'] },
      { name: 'Literature & Art', aliases: ['literature', 'art', 'seni'] },
      { name: 'Education & Schooling', aliases: ['education', 'pendidikan', 'sekolah'] },
      { name: "Children's & Infants' Books", aliases: ["children's books", 'buku anak'] },
      { name: 'Economics & Management', aliases: ['economics', 'ekonomi', 'management'] },
      { name: 'Science & Technology', aliases: ['science', 'teknologi'] },
      { name: 'Magazines & Newspapers', aliases: ['magazines', 'newspapers', 'koran'] },
      { name: 'Video & Music', aliases: ['video', 'music', 'musik'] },
    ],
  },
  {
    name: 'Household Appliances',
    aliases: ['household appliances', 'peralatan rumah tangga', 'peralatan rumah'],
    visualKey: 'air_purifier',
    subs: [
      { name: 'Home Appliances', aliases: ['home appliances', 'peralatan rumah'] },
      { name: 'Kitchen Appliances', aliases: ['kitchen appliances', 'blender', 'rice cooker', 'air fryer'] },
      { name: 'Large Home Appliances', aliases: ['large appliances', 'kulkas', 'mesin cuci'] },
      { name: 'Commercial Appliances', aliases: ['commercial', 'peralatan komersial'] },
    ],
  },
  {
    name: 'Health',
    aliases: ['health', 'kesehatan', 'health & wellness', 'health and wellness'],
    visualKey: 'collagen_box',
    subs: [
      { name: 'Nutrition & Wellness', aliases: ['nutrition', 'vitamin', 'supplement', 'suplemen', 'wellness'] },
      { name: 'Alternative Medications & Treatments', aliases: ['alternative', 'herbal', 'tradisional'] },
      { name: 'Medical Supplies', aliases: ['medical', 'alat kesehatan', 'masker', 'oximeter'] },
    ],
  },
  {
    name: 'Furniture',
    aliases: ['furniture', 'perabot', 'furnitur', 'mebel', 'perabot & furnitur'],
    visualKey: 'video_linen',
    subs: [
      { name: 'Commercial Furniture', aliases: ['commercial furniture', 'furnitur komersial'] },
      { name: 'Outdoor Furniture', aliases: ['outdoor furniture', 'furnitur luar ruang'] },
      { name: 'Indoor Furniture', aliases: ['indoor furniture', 'sofa', 'kursi', 'meja', 'lemari'] },
      { name: "Children's Furniture", aliases: ['kids furniture', 'furnitur anak'] },
      { name: 'Home Furniture', aliases: ['home furniture', 'perabot rumah'] },
    ],
  },
  {
    name: 'Jewelry Accessories & Derivatives',
    aliases: ['jewelry', 'jewellery', 'perhiasan', 'aksesoris perhiasan'],
    visualKey: 'lip_cream',
    subs: [
      { name: 'Natural Crystal', aliases: ['crystal', 'kristal'] },
      { name: 'Artificial Gemstones', aliases: ['gemstones', 'batu permata'] },
      { name: 'Platinum, Carat Gold', aliases: ['platinum', 'gold', 'emas'] },
      { name: 'Silver', aliases: ['silver', 'perak'] },
      { name: 'Non-natural Crystal', aliases: ['non-natural crystal', 'kristal sintetis'] },
      { name: 'Jade', aliases: ['jade', 'giok'] },
      { name: 'Semiprecious Stones', aliases: ['semiprecious', 'batu akik'] },
      { name: 'Pearl', aliases: ['pearl', 'mutiara'] },
      { name: 'Mellite', aliases: ['mellite'] },
      { name: 'Amber', aliases: ['amber', 'amber'] },
      { name: 'Gold', aliases: ['gold', 'emas'] },
      { name: 'Diamond', aliases: ['diamond', 'berlian'] },
      { name: 'Ruby, Sapphire & Emerald', aliases: ['ruby', 'sapphire', 'emerald', 'safir'] },
    ],
  },
  {
    name: 'Collectibles',
    aliases: ['collectibles', 'koleksi', 'kolektor', 'barang koleksi'],
    visualKey: 'video_serum',
    subs: [
      { name: 'Trading Cards & Accessories', aliases: ['trading cards', 'kartu koleksi', 'pokemon'] },
      { name: 'Sports Collectibles', aliases: ['sports collectibles', 'jersey koleksi'] },
      { name: 'Entertainment', aliases: ['entertainment', 'hiburan'] },
      { name: 'Cultural Items', aliases: ['cultural', 'budaya'] },
    ],
  },
  {
    name: 'Pre-Owned',
    aliases: ['pre-owned', 'preloved', 'pre-loved', 'bekas', 'second', 'barang bekas', 'pre owned'],
    visualKey: 'video_linen',
    subs: [
      { name: 'Footwear', aliases: ['sepatu bekas', 'footwear bekas'] },
      { name: 'Pre-Loved Luggage & Bags', aliases: ['tas bekas', 'preloved bags'] },
      { name: 'Fashion Accessories', aliases: ['aksesoris bekas', 'fashion accessories bekas'] },
      { name: 'Luggage & Travel', aliases: ['travel bekas', 'luggage bekas'] },
      { name: 'Collectible Trading Cards', aliases: ['kartu koleksi bekas', 'trading cards bekas'] },
      { name: 'Refurbished Phones & Electronics', aliases: ['hp bekas', 'refurbished phones'] },
    ],
  },
];

/** Pohon seed publik (nama kanonik) untuk dropdown admin. */
export const TIKTOK_SHOP_ID_SEED_TREE = TAXONOMY.map((main) => ({
  id: `cat_${slugifyCategory(main.name)}`,
  name: main.name,
  slug: slugifyCategory(main.name),
  aliases: main.aliases ?? [],
  subcategories: main.subs.map((sub) => ({
    id: `sub_${slugifyCategory(main.name)}_${slugifyCategory(sub.name)}`,
    name: sub.name,
    slug: slugifyCategory(sub.name),
    aliases: sub.aliases ?? [],
  })),
}));

export function sanitizeCategoryLabel(raw: string): string {
  if (!raw) return '';
  return String(raw)
    .normalize('NFKC')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/[<>]/g, ' ')
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_CATEGORY_NAME_LENGTH)
    .trim();
}

export function slugifyCategory(label: string): string {
  return sanitizeCategoryLabel(label)
    .toLowerCase()
    .replace(/&/g, ' ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)
    .replace(/-+$/g, '');
}

/** Normalisasi kunci pencocokan: huruf kecil, '&' -> 'dan', buang tanda baca. */
export function normalizeCategoryKey(raw: string): string {
  return String(raw ?? '')
    .normalize('NFKD')
    .toLowerCase()
    .replace(/&/g, ' dan ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function compactKey(raw: string): string {
  return normalizeCategoryKey(raw).replace(/\s+/g, '');
}

export function damerauLevenshtein(a: string, b: string): number {
  const s = a;
  const t = b;
  const m = s.length;
  const n = t.length;
  if (m === 0) return n;
  if (n === 0) return m;

  const d: number[][] = Array.from({ length: m + 1 }, () =>
    new Array<number>(n + 1).fill(0)
  );
  for (let i = 0; i <= m; i += 1) d[i][0] = i;
  for (let j = 0; j <= n; j += 1) d[0][j] = j;

  for (let i = 1; i <= m; i += 1) {
    for (let j = 1; j <= n; j += 1) {
      const cost = s[i - 1] === t[j - 1] ? 0 : 1;
      d[i][j] = Math.min(
        d[i - 1][j] + 1,
        d[i][j - 1] + 1,
        d[i - 1][j - 1] + cost
      );
      if (i > 1 && j > 1 && s[i - 1] === t[j - 2] && s[i - 2] === t[j - 1]) {
        d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
      }
    }
  }
  return d[m][n];
}

function buildSeedNodesInternal(): import('./types').CategoryNode[] {
  const now = new Date().toISOString();
  const nodes: import('./types').CategoryNode[] = [];

  TAXONOMY.forEach((main, mainIdx) => {
    const rootSlug = slugifyCategory(main.name);
    const rootId = `cat_${rootSlug}`;
    nodes.push({
      id: rootId,
      parentId: null,
      name: main.name,
      slug: rootSlug,
      sortOrder: (mainIdx + 1) * 10,
      isActive: true,
      status: 'active',
      source: 'seed',
      isAutoCreated: false,
      visualKey: main.visualKey,
      aliases: [...(main.aliases ?? [])],
      createdAt: now,
      updatedAt: now,
    });

    main.subs.forEach((sub, subIdx) => {
      const subSlug = slugifyCategory(sub.name);
      nodes.push({
        id: `sub_${rootSlug}_${subSlug}`,
        parentId: rootId,
        name: sub.name,
        slug: subSlug,
        sortOrder: (subIdx + 1) * 10,
        isActive: true,
        status: 'active',
        source: 'seed',
        isAutoCreated: false,
        visualKey: main.visualKey,
        aliases: [...(sub.aliases ?? [])],
        createdAt: now,
        updatedAt: now,
      });
    });
  });

  return nodes;
}

export function buildSeedCategoryNodes(): import('./types').CategoryNode[] {
  return buildSeedNodesInternal();
}

/** Migrasi label 10 kategori lama ke taksonomi baru. */
export const LEGACY_CATEGORY_MIGRATION_MAP: Record<
  string,
  { category?: string; subCategory?: string; isReview?: boolean }
> = {
  'beauty': { category: 'Beauty & Personal Care' },
  'beauty & skincare': { category: 'Beauty & Personal Care', subCategory: 'Skincare' },
  'beauty and skincare': { category: 'Beauty & Personal Care', subCategory: 'Skincare' },
  'fashion': { isReview: true },
  'other categories': { isReview: true },
  'other': { isReview: true },
  'electronics': { category: 'Phones & Electronics' },
  'home & living': { category: 'Home Supplies' },
  'home and living': { category: 'Home Supplies' },
  'food & beverage': { category: 'Food & Beverages' },
  'food and beverage': { category: 'Food & Beverages' },
  'health & wellness': { category: 'Health' },
  'health and wellness': { category: 'Health' },
  'mother & baby': { category: 'Baby & Maternity' },
  'mother and baby': { category: 'Baby & Maternity' },
  'sports & outdoor': { category: 'Sports & Outdoor' },
  'sports and outdoor': { category: 'Sports & Outdoor' },
  'automotive': { category: 'Automotive & Motorcycle' },
};

const LEGACY_SUBCATEGORY_MAP: Record<string, string> = {
  'sunscreen & uv care': 'Skincare',
  'sunscreen': 'Skincare',
  'skincare': 'Skincare',
  'skin care': 'Skincare',
  'makeup': 'Makeup',
  'hair care': 'Haircare & Styling',
  'fragrance': 'Fragrance',
  'bath & body': 'Bath & Body Care',
};

export interface LegacyCategoryMigrationResult {
  migrated: boolean;
  category: string;
  subCategory?: string;
  categoryId?: string;
  subcategoryId?: string;
  isReview?: boolean;
}

/**
 * Memetakan label lama + sub lama ke taksonomi baru. `hint` (caption/nama)
 * dipakai untuk menebak kategori bila label lama terlalu umum.
 */
export function mapLegacyItemCategory(
  category?: string | null,
  subCategory?: string | null,
  hint?: string | null
): LegacyCategoryMigrationResult {
  const nodes = buildSeedNodesInternal();
  const rawMain = sanitizeCategoryLabel(String(category ?? ''));
  const rawSub = sanitizeCategoryLabel(String(subCategory ?? ''));
  const key = rawMain.toLowerCase();
  const mapped = LEGACY_CATEGORY_MIGRATION_MAP[key];

  if (mapped?.isReview) {
    return { migrated: true, category: REVIEW_CATEGORY_LABEL, isReview: true };
  }

  if (mapped?.category) {
    const subKey = rawSub.toLowerCase();
    const mappedSub = LEGACY_SUBCATEGORY_MAP[subKey];
    const lookup = resolveCategoryInTree(
      mapped.category,
      mappedSub ?? (rawSub || undefined),
      nodes
    );
    return {
      migrated: true,
      category: lookup.category,
      subCategory: lookup.subCategory,
      categoryId: lookup.categoryId,
      subcategoryId: lookup.subcategoryId,
    };
  }

  // Label lama tidak dikenal: coba hint agar kategori lama "Home & Living" tidak salah.
  if (rawMain && hint) {
    const guess = autoCategorizeFromText(hint, nodes);
    if (guess) {
      return {
        migrated: true,
        category: guess.category,
        subCategory: guess.subCategory,
        categoryId: guess.categoryId,
        subcategoryId: guess.subcategoryId,
      };
    }
  }

  const lookup = resolveCategoryInTree(rawMain, rawSub || undefined, nodes);
  return {
    migrated: false,
    category: lookup.category || rawMain,
    subCategory: lookup.subCategory,
    categoryId: lookup.categoryId,
    subcategoryId: lookup.subcategoryId,
  };
}

export interface CategoryResolution {
  matched: boolean;
  matchedBy: 'exact' | 'alias' | 'fuzzy' | 'new';
  category: string;
  subCategory?: string;
  categoryId?: string;
  subcategoryId?: string;
  visualKey: string;
  needsSubCreate?: boolean;
}

function findBestFuzzy(
  needle: string,
  pool: Array<{ node: import('./types').CategoryNode; aliases: string[] }>
): { node: import('./types').CategoryNode; matchedBy: 'fuzzy'; distance: number } | null {
  const needleCompact = compactKey(needle);
  if (needleCompact.length < 4) return null;

  let best: { node: import('./types').CategoryNode; distance: number } | null = null;
  let bestCount = 0;
  for (const entry of pool) {
    const candidates = [entry.node.name, ...entry.aliases];
    for (const candidate of candidates) {
      const distance = damerauLevenshtein(needleCompact, compactKey(candidate));
      if (distance > 2) continue;
      if (!best || distance < best.distance) {
        best = { node: entry.node, distance };
        bestCount = 1;
      } else if (distance === best.distance) {
        bestCount += 1;
      }
    }
  }

  if (!best || bestCount !== 1) return null;
  return { node: best.node, matchedBy: 'fuzzy', distance: best.distance };
}

export function resolveCategoryInTree(
  rawMain?: string | null,
  rawSub?: string | null,
  categories?: import('./types').CategoryNode[]
): CategoryResolution {
  const nodes =
    categories && categories.length > 0 ? categories : buildSeedNodesInternal();
  const mainLabel = sanitizeCategoryLabel(String(rawMain ?? ''));
  const subLabel = sanitizeCategoryLabel(String(rawSub ?? ''));
  const mainKey = normalizeCategoryKey(mainLabel);
  const subKey = normalizeCategoryKey(subLabel);

  if (!mainKey) {
    return {
      matched: false,
      matchedBy: 'new',
      category: REVIEW_CATEGORY_LABEL,
      subCategory: subLabel || undefined,
      visualKey: 'video_skincare',
    };
  }

  const roots = nodes.filter((c) => c.parentId === null);
  const rootEntries = roots.map((node) => ({
    node,
    aliases: node.aliases ?? [],
  }));

  let root:
    | { node: import('./types').CategoryNode; matchedBy: 'exact' | 'alias' | 'fuzzy' }
    | null = null;

  const exactRoot = roots.find(
    (c) =>
      normalizeCategoryKey(c.name) === mainKey ||
      c.slug === mainKey.replace(/\s+/g, '-') ||
      c.id === mainLabel
  );
  if (exactRoot) {
    root = { node: exactRoot, matchedBy: 'exact' };
  }

  if (!root) {
    const aliasRoot = roots.find((c) =>
      (c.aliases ?? []).some((a) => normalizeCategoryKey(a) === mainKey)
    );
    if (aliasRoot) root = { node: aliasRoot, matchedBy: 'alias' };
  }

  if (!root) {
    const fuzzy = findBestFuzzy(mainLabel, rootEntries);
    if (fuzzy) root = { node: fuzzy.node, matchedBy: 'fuzzy' };
  }

  if (!root) {
    // Jika label ternyata nama sub global (mis. "Skincare"), angkat ke parent-nya.
    const subAsMain = nodes.find(
      (c) =>
        c.parentId !== null &&
        (normalizeCategoryKey(c.name) === mainKey ||
          (c.aliases ?? []).some((a) => normalizeCategoryKey(a) === mainKey))
    );
    if (subAsMain) {
      const parent = nodes.find((c) => c.id === subAsMain.parentId);
      if (parent) {
        return {
          matched: true,
          matchedBy: 'alias',
          category: parent.name,
          subCategory: subAsMain.name,
          categoryId: parent.id,
          subcategoryId: subAsMain.id,
          visualKey: subAsMain.visualKey ?? parent.visualKey ?? 'video_skincare',
        };
      }
    }

    return {
      matched: false,
      matchedBy: 'new',
      category: mainLabel,
      subCategory: subLabel || undefined,
      visualKey: 'video_skincare',
      needsSubCreate: Boolean(subLabel),
    };
  }

  const rootId = root.node.id;
  if (!subKey) {
    return {
      matched: true,
      matchedBy: root.matchedBy,
      category: root.node.name,
      categoryId: rootId,
      visualKey: root.node.visualKey ?? 'video_skincare',
    };
  }

  const subs = nodes.filter((c) => c.parentId === rootId);
  let sub = subs.find(
    (c) =>
      normalizeCategoryKey(c.name) === subKey ||
      c.slug === subKey.replace(/\s+/g, '-') ||
      c.id === subLabel
  );
  let subMatchedBy: 'exact' | 'alias' | 'fuzzy' = 'exact';

  if (!sub) {
    sub = subs.find((c) =>
      (c.aliases ?? []).some((a) => normalizeCategoryKey(a) === subKey)
    );
    if (sub) subMatchedBy = 'alias';
  }

  if (!sub) {
    const fuzzySub = findBestFuzzy(
      subLabel,
      subs.map((node) => ({ node, aliases: node.aliases ?? [] }))
    );
    if (fuzzySub) {
      sub = fuzzySub.node;
      subMatchedBy = 'fuzzy';
    }
  }

  if (!sub) {
    return {
      matched: true,
      matchedBy: root.matchedBy,
      category: root.node.name,
      subCategory: subLabel,
      categoryId: rootId,
      visualKey: root.node.visualKey ?? 'video_skincare',
      needsSubCreate: true,
    };
  }

  return {
    matched: true,
    matchedBy: subMatchedBy === 'exact' ? root.matchedBy : subMatchedBy,
    category: root.node.name,
    subCategory: sub.name,
    categoryId: rootId,
    subcategoryId: sub.id,
    visualKey: sub.visualKey ?? root.node.visualKey ?? 'video_skincare',
  };
}

export interface CategoryRule {
  category: string;
  subCategory?: string;
  visualKey: string;
  terms: string[];
}

const RULE_GROUPS: Array<{
  category: string;
  visualKey: string;
  rules: Array<{ subCategory?: string; terms: string[] }>;
}> = [
  {
    category: 'Beauty & Personal Care',
    visualKey: 'video_serum',
    rules: [
      { subCategory: 'Skincare', terms: ['skincare', 'skin care', 'serum', 'sunscreen', 'moisturizer', 'pelembab', 'perawatan kulit', 'niacinamide', 'brightening', 'anti aging', 'toner', 'essence', 'sheet mask'] },
      { subCategory: 'Makeup', terms: ['makeup', 'make up', 'foundation', 'lipstick', 'lip cream', 'eyeshadow', 'mascara', 'blush', 'kosmetik'] },
      { subCategory: 'Haircare & Styling', terms: ['haircare', 'hair care', 'shampoo', 'conditioner', 'hair mask', 'perawatan rambut', 'cat rambut'] },
      { subCategory: 'Fragrance', terms: ['parfum', 'perfume', 'fragrance', 'aromatherapy'] },
      { subCategory: 'Bath & Body Care', terms: ['body care', 'bodycare', 'sabun', 'body wash', 'lulur'] },
    ],
  },
  {
    category: 'Muslim Fashion',
    visualKey: 'video_hijab',
    rules: [
      { subCategory: 'Hijabs', terms: ['hijab', 'kerudung', 'jilbab', 'pashmina', 'voal', 'hijab instant'] },
      { subCategory: "Women's Islamic Clothing", terms: ['gamis', 'abaya', 'tunik', 'baju muslim', 'busana muslim'] },
      { subCategory: "Men's Islamic Clothing", terms: ['baju koko', 'koko', 'baju muslim pria'] },
      { subCategory: 'Prayer Attire & Equipment', terms: ['mukena', 'sajadah', 'perlengkapan sholat'] },
    ],
  },
  {
    category: 'Phones & Electronics',
    visualKey: 'earbuds_case',
    rules: [
      { subCategory: 'Mobile Phone Accessories', terms: ['case hp', 'casing', 'charger', 'powerbank', 'aksesoris hp', 'tempered glass', 'screen protector'] },
      { subCategory: 'Audio & Video', terms: ['earbuds', 'earpods', 'tws', 'speaker', 'headset', 'earphone', 'soundbar', 'bluetooth'] },
      { subCategory: 'Smart & Wearable Devices', terms: ['smartwatch', 'smart watch', 'wearable', 'jam pintar'] },
      { subCategory: 'Phones & Tablets', terms: ['smartphone', 'tablet', 'iphone', 'android', 'hp'] },
      { subCategory: 'Gaming & Consoles', terms: ['gaming', 'console', 'joystick', 'konsol'] },
      { subCategory: 'Cameras & Photography', terms: ['kamera', 'camera', 'lensa'] },
    ],
  },
  {
    category: 'Fashion Accessories',
    visualKey: 'video_linen',
    rules: [
      { subCategory: 'Eyewear', terms: ['kacamata', 'sunglasses', 'frame kacamata'] },
      { subCategory: 'Fashion Watches & Accessories', terms: ['jam tangan', 'watch', 'smartwatch fashion'] },
      { subCategory: 'Hair Accessories', terms: ['aksesoris rambut', 'hairpin', 'bandana', 'scrunchie'] },
    ],
  },
  {
    category: 'Menswear & Underwear',
    visualKey: 'video_linen',
    rules: [
      { subCategory: "Men's Tops", terms: ['kemeja', 'kaos pria', 'polo', 'shirt pria', 'atasan pria'] },
      { subCategory: "Men's Bottoms", terms: ['celana pria', 'pendek pria'] },
      { subCategory: "Men's Suits & Sets", terms: ['jas', 'suit', 'blazer'] },
    ],
  },
  {
    category: 'Womenswear & Underwear',
    visualKey: 'video_hijab',
    rules: [
      { subCategory: "Women's Tops", terms: ['blouse', 'atasan', 'kaos', 't-shirt', 'crop top'] },
      { subCategory: "Women's Dresses", terms: ['dress', 'gaun', 'maxi dress', 'rok'] },
      { subCategory: "Women's Bottoms", terms: ['celana', 'rok', 'skirt', 'legging'] },
      { subCategory: "Women's Underwear", terms: ['bra', 'panties', 'lingerie', 'pakaian dalam'] },
    ],
  },
  {
    category: 'Home Supplies',
    visualKey: 'air_purifier',
    rules: [
      { subCategory: 'Home Decor', terms: ['home decor', 'dekorasi', 'ornamen', 'vas', 'wall art'] },
      { subCategory: 'Home Organizers', terms: ['organizer', 'rak', 'storage', 'penyimpanan'] },
      { subCategory: 'Home Care Supplies', terms: ['pembersih', 'cleaning', 'detergent', 'pewangi', 'sapu', 'pel'] },
      { subCategory: 'Laundry Tools & Accessories', terms: ['laundry', 'setrika', 'cucian', 'hanger'] },
      { subCategory: 'Festive & Party Supplies', terms: ['party', 'festival', 'perayaan', 'dekorasi pesta', 'balon'] },
    ],
  },
  {
    category: 'Kitchenware',
    visualKey: 'tumbler',
    rules: [
      { subCategory: 'Cookware', terms: ['panci', 'wajan', 'cookware', 'steamer', 'rice pot'] },
      { subCategory: 'Drinkware', terms: ['tumbler', 'botol minum', 'gelas', 'bottle'] },
      { subCategory: 'Kitchen Utensils & Gadgets', terms: ['alat dapur', 'utensil', 'spatula', 'knife'] },
      { subCategory: 'Tea & Coffeeware', terms: ['teh', 'kopi', 'tea set', 'coffee maker'] },
    ],
  },
  {
    category: 'Food & Beverages',
    visualKey: 'matcha_pouch',
    rules: [
      { subCategory: 'Snacks', terms: ['snack', 'camilan', 'keripik', 'kerupuk', 'biskuit'] },
      { subCategory: 'Drinks', terms: ['minuman', 'kopi', 'coffee', 'tea', 'teh', 'juice', 'matcha', 'latte', 'premix'] },
      { subCategory: 'Staples & Cooking Essentials', terms: ['beras', 'minyak goreng', 'gula', 'bumbu'] },
      { subCategory: 'Milk & Dairy', terms: ['susu', 'milk', 'keju', 'yogurt'] },
    ],
  },
  {
    category: 'Sports & Outdoor',
    visualKey: 'video_yoga',
    rules: [
      { subCategory: 'Fitness', terms: ['fitness', 'gym', 'yoga', 'dumbbell', 'matras', 'olahraga'] },
      { subCategory: 'Camping & Hiking', terms: ['camping', 'hiking', 'tenda', 'gunung', 'sleeping bag'] },
      { subCategory: 'Sports Footwear', terms: ['sepatu olahraga', 'running shoes', 'sneakers'] },
      { subCategory: 'Sport & Outdoor Clothing', terms: ['baju olahraga', 'sportswear', 'jersey'] },
    ],
  },
  {
    category: 'Luggage & Bags',
    visualKey: 'video_hijab',
    rules: [
      { subCategory: "Women's Bags", terms: ['tas wanita', 'handbag', 'tote bag', 'sling bag', 'tas selempang'] },
      { subCategory: 'Luggage & Travel Bags', terms: ['koper', 'travel bag', 'tas travel', 'luggage'] },
      { subCategory: 'Functional Bags', terms: ['ransel', 'backpack', 'tas fungsional'] },
    ],
  },
  {
    category: 'Shoes',
    visualKey: 'video_linen',
    rules: [
      { subCategory: "Women's Shoes", terms: ['sepatu wanita', 'heels', 'flat shoes', 'sneakers wanita'] },
      { subCategory: "Men's Shoes", terms: ['sepatu pria', 'boots', 'formal shoes'] },
    ],
  },
  {
    category: 'Toys & Hobbies',
    visualKey: 'video_baby',
    rules: [
      { subCategory: 'Dolls & Stuffed Toys', terms: ['boneka', 'doll', 'stuffed', 'plush'] },
      { subCategory: 'Games & Puzzles', terms: ['puzzle', 'board game', 'lego', 'games'] },
      { subCategory: 'Educational Toys', terms: ['mainan edukasi', 'educational'] },
      { subCategory: 'Electric & Remote Control Toys', terms: ['remote control', 'rc car', 'mainan remot'] },
    ],
  },
  {
    category: 'Automotive & Motorcycle',
    visualKey: 'earbuds_case',
    rules: [
      { subCategory: 'Car Interior Accessories', terms: ['aksesoris mobil', 'interior mobil', 'car accessories', 'sarung jok', 'mobil'] },
      { subCategory: 'Motorcycle Accessories', terms: ['aksesoris motor', 'helm', 'motorcycle', 'motor'] },
      { subCategory: 'Car Electronics', terms: ['car electronics', 'elektronik mobil', 'camera mobil', 'dashcam'] },
      { subCategory: 'Auto Replacement Parts', terms: ['spare part', 'oli', 'ban'] },
    ],
  },
  {
    category: "Kids' Fashion",
    visualKey: 'video_baby',
    rules: [
      { subCategory: "Girls' Clothes", terms: ['baju anak perempuan', 'dress anak', 'girls clothes'] },
      { subCategory: "Boys' Clothes", terms: ['baju anak laki-laki', 'boys clothes'] },
      { subCategory: "Girls' Footwear", terms: ['sepatu anak'] },
    ],
  },
  {
    category: 'Baby & Maternity',
    visualKey: 'video_baby',
    rules: [
      { subCategory: 'Baby Clothing & Shoes', terms: ['baju bayi', 'popok', 'diaper', 'baby clothing'] },
      { subCategory: 'Baby Care & Health', terms: ['baby lotion', 'minyak telon', 'perawatan bayi'] },
      { subCategory: 'Nursing & Feeding', terms: ['botol susu', 'breastfeeding', 'nursing'] },
      { subCategory: 'Baby Gear', terms: ['stroller', 'kereta bayi'] },
    ],
  },
  {
    category: 'Pet Supplies',
    visualKey: 'video_baby',
    rules: [
      { subCategory: 'Dog & Cat Food', terms: ['makanan kucing', 'makanan anjing', 'cat food', 'dog food'] },
      { subCategory: 'Dog & Cat Accessories', terms: ['kalung kucing', 'leash', 'aksesoris hewan'] },
      { subCategory: 'Dog & Cat Litter', terms: ['pasir kucing', 'litter'] },
      { subCategory: 'Dog & Cat Grooming', terms: ['grooming', 'sampo hewan'] },
    ],
  },
  {
    category: 'Health',
    visualKey: 'collagen_box',
    rules: [
      { subCategory: 'Nutrition & Wellness', terms: ['vitamin', 'supplement', 'suplemen', 'wellness', 'kesehatan'] },
      { subCategory: 'Medical Supplies', terms: ['masker', 'alat kesehatan', 'oximeter', 'medical'] },
    ],
  },
  {
    category: 'Furniture',
    visualKey: 'video_linen',
    rules: [
      { subCategory: 'Indoor Furniture', terms: ['sofa', 'kursi', 'meja', 'lemari', 'furnitur', 'perabot'] },
      { subCategory: 'Outdoor Furniture', terms: ['outdoor furniture', 'kursi taman'] },
    ],
  },
  {
    category: 'Computers & Office Equipment',
    visualKey: 'earbuds_case',
    rules: [
      { subCategory: 'Computer Accessories', terms: ['keyboard', 'mouse', 'monitor', 'aksesoris komputer'] },
      { subCategory: 'Office Stationery & Supplies', terms: ['pulpen', 'buku tulis', 'stationery', 'alat tulis'] },
      { subCategory: 'Desktop Computers, Laptops & Tablets', terms: ['laptop', 'notebook', 'desktop', 'macbook'] },
    ],
  },
  {
    category: 'Jewelry Accessories & Derivatives',
    visualKey: 'lip_cream',
    rules: [
      { subCategory: 'Silver', terms: ['silver', 'perak', 'anting', 'kalung', 'cincin', 'gelang'] },
      { subCategory: 'Pearl', terms: ['pearl', 'mutiara'] },
    ],
  },
  {
    category: 'Books, Magazines & Audio',
    visualKey: 'video_serum',
    rules: [
      { subCategory: "Children's & Infants' Books", terms: ['buku anak', 'children books'] },
      { subCategory: 'Education & Schooling', terms: ['buku sekolah', 'pendidikan'] },
    ],
  },
  {
    category: 'Household Appliances',
    visualKey: 'air_purifier',
    rules: [
      { subCategory: 'Kitchen Appliances', terms: ['blender', 'rice cooker', 'air fryer', 'microwave', 'kulkas'] },
      { subCategory: 'Home Appliances', terms: ['vacuum', 'setrika uap', 'fan'] },
    ],
  },
  {
    category: 'Tools & Hardware',
    visualKey: 'air_purifier',
    rules: [
      { subCategory: 'Power Tools', terms: ['drill', 'bor', 'power tools'] },
      { subCategory: 'Hand Tools', terms: ['obeng', 'tang', 'hand tools'] },
    ],
  },
  {
    category: 'Textiles & Soft Furnishings',
    visualKey: 'video_hijab',
    rules: [{ subCategory: 'Bedding and Linens', terms: ['sprei', 'bedding', 'bed cover', 'sarung bantal'] }],
  },
  {
    category: 'Home Improvement',
    visualKey: 'air_purifier',
    rules: [
      { subCategory: 'Lights & Lighting', terms: ['lampu', 'lighting', 'led'] },
      { subCategory: 'Smart Home Systems', terms: ['smart home', 'rumah pintar'] },
    ],
  },
  {
    category: 'Pre-Owned',
    visualKey: 'video_linen',
    rules: [{ subCategory: 'Refurbished Phones & Electronics', terms: ['refurbished', 'hp bekas', 'second'] }],
  },
  {
    category: 'Collectibles',
    visualKey: 'video_serum',
    rules: [{ subCategory: 'Trading Cards & Accessories', terms: ['trading cards', 'kartu koleksi', 'pokemon card'] }],
  },
];

export const TIKTOK_AUTO_CATEGORY_RULES: CategoryRule[] = RULE_GROUPS.flatMap((group) =>
  group.rules.map((rule) => ({
    category: group.category,
    subCategory: rule.subCategory,
    visualKey: group.visualKey,
    terms: rule.terms,
  }))
);

function autoCategorizeFromText(
  text: string,
  nodes: import('./types').CategoryNode[]
): { category: string; subCategory?: string; categoryId?: string; subcategoryId?: string } | null {
  const lower = String(text).toLowerCase();
  let best: { rule: CategoryRule; score: number } | null = null;
  let ties = 0;
  for (const rule of TIKTOK_AUTO_CATEGORY_RULES) {
    let score = 0;
    for (const term of rule.terms) {
      if (lower.includes(term)) score += term.includes(' ') ? 2 : 1;
    }
    if (score > 0) {
      if (!best || score > best.score) {
        best = { rule, score };
        ties = 1;
      } else if (score === best.score) {
        ties += 1;
      }
    }
  }
  if (!best || ties > 1) return null;
  const lookup = resolveCategoryInTree(best.rule.category, best.rule.subCategory, nodes);
  if (!lookup.matched) return null;
  return {
    category: lookup.category,
    subCategory: lookup.subCategory,
    categoryId: lookup.categoryId,
    subcategoryId: lookup.subcategoryId,
  };
}

export interface CategoryCountBreakdown {
  content: number;
  products: number;
  keywords: number;
  total: number;
}

export interface CategoryTreeWithCounts {
  main: import('./types').CategoryNode;
  subcategories: Array<import('./types').CategoryNode & { counts: CategoryCountBreakdown }>;
  counts: CategoryCountBreakdown;
}

function emptyCounts(): CategoryCountBreakdown {
  return { content: 0, products: 0, keywords: 0, total: 0 };
}

export function buildCategoryTreeWithCounts(
  categories: import('./types').CategoryNode[],
  data: {
    videos?: Array<{ categoryId?: string; subcategoryId?: string; category?: string; subCategory?: string }>;
    products?: Array<{ categoryId?: string; subcategoryId?: string; category?: string; subCategory?: string }>;
    keywords?: Array<{ categoryId?: string; subcategoryId?: string; category?: string; subCategory?: string }>;
  },
  options?: { includeHidden?: boolean; includePending?: boolean }
): CategoryTreeWithCounts[] {
  const nodes = categories.length > 0 ? categories : buildSeedNodesInternal();
  const nodeById = new Map(nodes.map((n) => [n.id, n]));
  const roots = nodes.filter((n) => n.parentId === null);
  const countsByRoot = new Map<string, CategoryCountBreakdown>();
  const countsBySub = new Map<string, CategoryCountBreakdown>();
  for (const root of roots) {
    countsByRoot.set(root.id, emptyCounts());
    for (const sub of nodes.filter((n) => n.parentId === root.id)) {
      countsBySub.set(sub.id, emptyCounts());
    }
  }

  const bump = (rootId: string, subId: string | null, kind: keyof Omit<CategoryCountBreakdown, 'total'>) => {
    const rootCounts = countsByRoot.get(rootId);
    if (rootCounts) {
      rootCounts[kind] += 1;
      rootCounts.total += 1;
    }
    if (subId) {
      const subCounts = countsBySub.get(subId);
      if (subCounts) {
        subCounts[kind] += 1;
        subCounts.total += 1;
      }
    }
  };

  const resolveItem = (
    item: { categoryId?: string; subcategoryId?: string; category?: string; subCategory?: string }
  ): { rootId?: string; subId?: string } => {
    let rootId = item.categoryId && nodeById.has(item.categoryId) ? item.categoryId : undefined;
    let subId = item.subcategoryId && nodeById.has(item.subcategoryId) ? item.subcategoryId : undefined;

    if (!rootId) {
      const lookup = resolveCategoryInTree(item.category, item.subCategory, nodes);
      if (lookup.matched && lookup.categoryId) {
        rootId = lookup.categoryId;
        subId = lookup.subcategoryId;
      }
    }
    if (!subId && rootId && item.subCategory) {
      const parent = nodeById.get(rootId);
      const lookup = resolveCategoryInTree(parent?.name, item.subCategory, nodes);
      if (lookup.matched && lookup.subcategoryId) subId = lookup.subcategoryId;
    }
    return { rootId, subId };
  };

  for (const video of data.videos ?? []) {
    const { rootId, subId } = resolveItem(video);
    if (rootId) bump(rootId, subId ?? null, 'content');
  }
  for (const product of data.products ?? []) {
    const { rootId, subId } = resolveItem(product);
    if (rootId) bump(rootId, subId ?? null, 'products');
  }
  for (const keyword of data.keywords ?? []) {
    const { rootId, subId } = resolveItem(keyword);
    if (rootId) bump(rootId, subId ?? null, 'keywords');
  }

  const includeHidden = options?.includeHidden ?? false;
  const includePending = options?.includePending ?? false;
  const visible = (node: import('./types').CategoryNode) =>
    node.isActive &&
    (includeHidden || node.status !== 'hidden') &&
    (includePending || node.status !== 'pending_review');

  const tree: CategoryTreeWithCounts[] = [];
  const sortedRoots = [...roots].sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));
  for (const root of sortedRoots) {
    if (!visible(root)) continue;
    const subs = nodes
      .filter((n) => n.parentId === root.id && visible(n))
      .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name))
      .map((sub) => ({ ...sub, counts: countsBySub.get(sub.id) ?? emptyCounts() }));
    tree.push({
      main: root,
      subcategories: subs,
      counts: countsByRoot.get(root.id) ?? emptyCounts(),
    });
  }
  return tree;
}

export function listActiveCategoryNames(): string[] {
  return buildSeedNodesInternal()
    .filter((n) => n.parentId === null)
    .map((n) => n.name);
}
