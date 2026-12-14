import {fileURLToPath} from 'node:url';
const sqliteShim = fileURLToPath(new URL('./w33-review-sqlite-shim.mjs',import.meta.url));
export default {
 resolve:{alias:[{find:'node:sqlite',replacement:sqliteShim},{find:'sqlite',replacement:sqliteShim}]},
 test:{environment:'node',include:['server/investment/cli/w33CliTransport.review.test.ts','server/investment/cli/w33QuoteAssessmentCli.test.ts','server/investment/w33SessionCalendar.test.ts','server/investment/companyPriceContext.test.ts','server/market-data/quoteConsumptionBoundary.test.ts','server/market-data/dhanMarketDataTransport.test.ts'],testTimeout:20000}
};
