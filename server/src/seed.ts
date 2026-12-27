import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createUser } from './auth.js';
import { CONFIG } from './config.js';
import { connectDb, disconnectDb } from './db.js';
import { DishModel, OrderModel, RestaurantModel, UserModel } from './models.js';

interface SeedRestaurant {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  lat: number;
  lng: number;
  rating: number;
  open_hours: string;
  is_open: boolean;
  price_band: number;
}

interface SeedDish {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: 'veg' | 'egg' | 'nonveg';
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
  rating: number;
}

export async function seedDatabase(options?: { force?: boolean; quiet?: boolean }): Promise<{
  restaurants: number;
  dishes: number;
  demoUserEmail: string;
}> {
  let restaurantsCount = await RestaurantModel.countDocuments();
  let dishesCount = await DishModel.countDocuments();

  if (options?.force || restaurantsCount === 0 || dishesCount === 0) {
    const restaurantsRaw = JSON.parse(
      fs.readFileSync(path.join(CONFIG.dataDir, 'restaurants.json'), 'utf-8')
    ) as SeedRestaurant[];
    const dishesRaw = JSON.parse(
      fs.readFileSync(path.join(CONFIG.dataDir, 'dishes.json'), 'utf-8')
    ) as SeedDish[];

    await RestaurantModel.bulkWrite(
      restaurantsRaw.map((r) => ({
        updateOne: {
          filter: { id: r.id },
          update: {
            $set: {
              id: r.id,
              name: r.name,
              city: r.city,
              cuisine: r.cuisine,
              description: r.description,
              lat: r.lat,
              lng: r.lng,
              rating: r.rating,
              openHours: r.open_hours,
              isOpen: Boolean(r.is_open),
              priceBand: r.price_band,
            },
          },
          upsert: true,
        },
      })),
      { ordered: false }
    );

    await DishModel.bulkWrite(
      dishesRaw.map((d) => ({
        updateOne: {
          filter: { id: d.id },
          update: {
            $set: {
              id: d.id,
              restaurantId: d.restaurant_id,
              name: d.name,
              vegType: d.veg_type,
              jainFriendly: Boolean(d.jain_friendly),
              spiceLevel: d.spice_level,
              allergens: d.allergens || [],
              price: d.price,
              prepMinutes: d.prep_minutes,
              rating: d.rating,
            },
          },
          upsert: true,
        },
      })),
      { ordered: false }
    );

    restaurantsCount = restaurantsRaw.length;
    dishesCount = dishesRaw.length;
  }

  // Ensure demo account exists with sample order history for G2 ("your usual?")
  const demoEmail = 'demo@twiggy.in';
  const existingDemo = await UserModel.findOne({ email: demoEmail }).lean();
  if (!existingDemo) {
    const { user } = await createUser({
      name: 'Aarav Sharma',
      email: demoEmail,
      password: 'twiggy123',
      city: 'Bengaluru',
      address: '100 Feet Road, Indiranagar, Bengaluru',
      diet: 'veg',
      allergens: ['peanut'],
      default_budget: 500,
    });

    // Seed 2 realistic past delivered orders from R001 so G2 preference memory lights up immediately
    const r001 = await RestaurantModel.findOne({ id: 'R001' }).lean();
    const sampleDishes = await DishModel.find({
      restaurantId: 'R001',
      vegType: 'veg',
      allergens: { $ne: 'peanut' },
    })
      .limit(2)
      .lean();

    if (r001 && sampleDishes.length > 0) {
      const d = sampleDishes[0];
      const pastDate = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000);
      const deliveredDate = new Date(pastDate.getTime() + 28 * 60 * 1000);
      const pastTime = pastDate.toISOString();
      const deliveredTime = deliveredDate.toISOString();
      const items = [
        {
          dish_id: d.id,
          restaurant_id: r001.id,
          restaurant_name: r001.name,
          name: d.name,
          veg_type: 'veg' as const,
          jain_friendly: Boolean(d.jainFriendly),
          spice_level: d.spiceLevel,
          allergens: d.allergens || [],
          unit_price: d.price,
          quantity: 1,
          line_total: d.price,
          prep_minutes: d.prepMinutes,
        },
      ];
      const subtotal = d.price;
      const deliveryFee = subtotal >= 499 ? 0 : 29;
      const gst = Math.round(subtotal * 0.05);
      const total = subtotal + deliveryFee + 5 + gst;
      const history = [
        { status: 'PLACED' as const, at: pastTime, note: 'Order placed via Genie' },
        { status: 'ACCEPTED' as const, at: pastTime, note: `${r001.name} confirmed your order` },
        { status: 'PREPARING' as const, at: pastTime, note: 'Chef is preparing your meal' },
        { status: 'OUT_FOR_DELIVERY' as const, at: deliveredTime, note: 'Rider picked up your order' },
        { status: 'DELIVERED' as const, at: deliveredTime, note: 'Delivered to Indiranagar' },
      ];

      for (let i = 1; i <= 2; i++) {
        await OrderModel.updateOne(
          { id: `ord_seed_demo_${i}` },
          {
            $setOnInsert: {
              id: `ord_seed_demo_${i}`,
              userId: user.id,
              restaurantId: r001.id,
              restaurantName: r001.name,
              status: 'DELIVERED',
              items,
              subtotal,
              deliveryFee,
              platformFee: 5,
              gst,
              total,
              deliveryAddress: user.address,
              city: 'Bengaluru',
              etaMinutes: 24,
              statusHistory: history,
              confirmationId: `cfm_seed_${i}`,
              createdAt: new Date(Date.now() - i * 3 * 24 * 60 * 60 * 1000),
              updatedAt: deliveredDate,
            },
          },
          { upsert: true }
        );
      }
    }
  }

  if (!options?.quiet) {
    console.log(
      `Seeded Twiggy MongoDB: ${restaurantsCount} restaurants, ${dishesCount} dishes (demo: ${demoEmail} / twiggy123)`
    );
  }

  return { restaurants: restaurantsCount, dishes: dishesCount, demoUserEmail: demoEmail };
}

const isDirectRun = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isDirectRun) {
  (async () => {
    await connectDb();
    try {
      await seedDatabase({ force: process.argv.includes('--force') });
    } finally {
      await disconnectDb();
    }
  })().catch((err) => {
    console.error('Seed failed:', err);
    process.exit(1);
  });
}
