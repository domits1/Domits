const { defineConfig } = require('cypress');
module.exports = defineConfig({
  component: {
    devServer: { framework: 'react', bundler: 'webpack', webpackConfig: {
      mode: 'development', resolve: { extensions: ['.js', '.jsx'] },
      module: { rules: [
        { test: /\.jsx?$/, exclude: /node_modules/, use: { loader: 'babel-loader', options: { presets: ['@babel/preset-env', ['@babel/preset-react', { runtime: 'automatic' }]] } } },
        { test: /\.module\.css$/, use: ['style-loader', { loader: 'css-loader', options: { modules: true } }] },
        { test: /\.scss$/, use: ['style-loader', 'css-loader', 'sass-loader'] },
      ] },
    } },
    specPattern: 'src/features/review/tests/cypress/PublicReviews.cy.jsx', supportFile: false,
    setupNodeEvents(on) { on('before:browser:launch', (browser, launchOptions) => { if (browser.name === 'electron') { launchOptions.preferences.width = 1800; launchOptions.preferences.height = 1100; } return launchOptions; }); },
  },
  screenshotsFolder: '../../docs/internal/eng-reviews/assets/guest-review-filter-layout',
  video: false,
});
