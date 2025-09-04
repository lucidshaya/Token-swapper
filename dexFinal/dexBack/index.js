// index.js (backend, no changes needed)
const express = require("express");
const Moralis = require("moralis").default;
const cors = require("cors");
require("dotenv").config();

const app = express();
const port = 3001;

// Middleware
app.use(cors());
app.use(express.json());

// Validate environment variables
if (!process.env.MORALIS_KEY) {
  console.error("Error: MORALIS_KEY is not set in .env file");
  process.exit(1);
}

// API endpoint to fetch token prices
app.get("/tokenPrice", async (req, res) => {
  try {
    const { addressOne, addressTwo } = req.query;

    // Validate query parameters
    if (!addressOne || !addressTwo) {
      return res.status(400).json({ error: "Missing addressOne or addressTwo in query parameters" });
    }

    // Validate Ethereum addresses
    if (!/^0x[a-fA-F0-9]{40}$/.test(addressOne) || !/^0x[a-fA-F0-9]{40}$/.test(addressTwo)) {
      return res.status(400).json({ error: "Invalid Ethereum address format" });
    }

    // Fetch token prices from Moralis
    console.log(`Fetching prices for: ${addressOne}, ${addressTwo}`);
    const [responseOne, responseTwo] = await Promise.all([
      Moralis.EvmApi.token.getTokenPrice({ address: addressOne, chain: "0x1" }),
      Moralis.EvmApi.token.getTokenPrice({ address: addressTwo, chain: "0x1" }),
    ]);

    // Validate response data
    if (!responseOne.raw.usdPrice || !responseTwo.raw.usdPrice) {
      return res.status(500).json({ error: "Failed to retrieve valid USD prices for one or both tokens" });
    }

    // Calculate USD prices and ratio
    const usdPrices = {
      tokenOne: responseOne.raw.usdPrice,
      tokenTwo: responseTwo.raw.usdPrice,
      ratio: responseOne.raw.usdPrice / responseTwo.raw.usdPrice,
    };

    return res.status(200).json(usdPrices);
  } catch (error) {
    console.error("Error fetching token prices:", error.message, error.stack);
    return res.status(500).json({ error: "Failed to fetch token prices", details: error.message });
  }
});

// Start Moralis and Express server
async function startServer() {
  try {
    console.log("MORALIS_KEY:", process.env.MORALIS_KEY ? "Set" : "Not set");
    await Moralis.start({
      apiKey: process.env.MORALIS_KEY,
    });
    app.listen(port, () => {
      console.log(`Server running on port ${port}`);
    });
  } catch (error) {
    console.error("Failed to start Moralis:", error.message, error.stack);
    process.exit(1);
  }
}

startServer();