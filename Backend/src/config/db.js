const mongoose = require('mongoose');
module.exports = async function connectDB(uri) {
  // Return the connection promise so HTTP startup cannot race database readiness.
  return mongoose.connect(uri, { serverSelectionTimeoutMS: 10000 });
};
