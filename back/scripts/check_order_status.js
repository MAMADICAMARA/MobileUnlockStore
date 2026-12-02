'use strict';
require('dotenv').config();
const mongoose = require('mongoose');

mongoose.connect(process.env.MONGO_URI).then(async () => {
  const orders = await mongoose.connection.db.collection('orders')
    .find({ providerState: { $ne: null } })
    .sort({ createdAt: -1 }).limit(5).toArray();

  orders.forEach(o => {
    console.log(`\n_id               : ${o._id}`);
    console.log(`status            : ${o.status}`);
    console.log(`providerState     : ${o.providerState}`);
    console.log(`providerWorkflow  : ${o.providerWorkflow}`);
    console.log(`providerNextAction: ${o.providerNextActionAt}`);
    console.log(`providerOrderUuid : ${o.providerOrderUuid}`);
    console.log(`providerReplay    : ${o.providerReplay}`);
  });

  await mongoose.disconnect();
});
