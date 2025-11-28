/**
 * Migration script to fix the hostProfile.channelSlug index
 * Run this once to fix the existing database index issue
 *
 * Usage: npx ts-node scripts/fix-user-index.ts
 */

import mongoose from "mongoose";
import dotenv from "dotenv";

dotenv.config();

async function fixUserIndex() {
  try {
    const mongoUri =
      process.env.MONGODB_URI ||
      `mongodb://${process.env.MONGODB_USERNAME || "local"}:${process.env.MONGODB_PASSWORD || "admin123"}@${
        process.env.MONGODB_HOST || "localhost"
      }:${process.env.MONGODB_PORT || "27017"}/${process.env.MONGODB_DATABASE || "live-streaming"}?authSource=admin`;

    console.log("🔌 Connecting to MongoDB...");
    await mongoose.connect(mongoUri);

    const db = mongoose.connection.db;
    if (!db) {
      throw new Error("Database connection failed");
    }

    const collection = db.collection("users");
    const indexes = await collection.indexes();

    console.log("\n📋 Current indexes:");
    indexes.forEach((idx) => {
      console.log(`  - ${idx.name}: ${JSON.stringify(idx.key)}`);
    });

    // Find and drop the problematic index
    const problematicIndex = indexes.find(
      (idx) => idx.name === "hostProfile.channelSlug_1" || idx.name === "hostProfile.channelSlug_1_1"
    );

    if (problematicIndex) {
      console.log(`\n🗑️  Dropping old index: ${problematicIndex.name}`);
      await collection.dropIndex(problematicIndex.name);
      console.log("✅ Old index dropped");
    } else {
      console.log("\n⚠️  No problematic index found (may have been dropped already)");
    }

    // Create the new sparse unique index
    console.log("\n📝 Creating new sparse unique index...");
    await collection.createIndex(
      { "hostProfile.channelSlug": 1 },
      {
        unique: true,
        sparse: true,
        name: "hostProfile.channelSlug_1",
      }
    );
    console.log("✅ New sparse unique index created");

    // Verify the new index
    const newIndexes = await collection.indexes();
    const newIndex = newIndexes.find((idx) => idx.name === "hostProfile.channelSlug_1");

    if (newIndex) {
      console.log("\n✅ Verification:");
      console.log(`  - Index name: ${newIndex.name}`);
      console.log(`  - Unique: ${newIndex.unique}`);
      console.log(`  - Sparse: ${newIndex.sparse}`);
    }

    console.log("\n🎉 Migration completed successfully!");
  } catch (error) {
    console.error("❌ Migration failed:", error);
    process.exit(1);
  } finally {
    await mongoose.disconnect();
    console.log("\n🔌 Disconnected from MongoDB");
  }
}

fixUserIndex();
