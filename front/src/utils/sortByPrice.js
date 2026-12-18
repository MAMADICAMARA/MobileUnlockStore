// Du moins cher au plus cher ; un service sans prix passe en dernier.
const priceOf = (service) => (typeof service.price === 'number' ? service.price : Number.MAX_VALUE);

export const sortByPrice = (services) => [...services].sort((a, b) => priceOf(a) - priceOf(b));
