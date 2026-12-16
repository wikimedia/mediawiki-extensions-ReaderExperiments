'use strict';

const { defineConfig, globalIgnores } = require( 'eslint/config' );
const wikimedia = require( 'eslint-config-wikimedia/flat' );

// Directories with their own config, which other configs don't apply to.
// These were directories with `"root": true` in .eslintrc.json.
const rootDirs = {
	resources: [ 'resources/**' ],
	tests: [ 'tests/jest/**' ]
};

module.exports = defineConfig( [
	globalIgnores( [
		// Build
		'vendor/',
		'coverage/',

		// Third-party libraries
		'resources/lib/*',
		'!resources/lib/foreign-resources.*',

		// Language files written automatically by TranslateWiki
		'**/i18n/**/*.json',
		'!**/i18n/**/en.json',
		'!**/i18n/**/qqq.json'
	] ),

	// Gruntfile.js, etc.
	{
		ignores: Object.values( rootDirs ).flat(),
		extends: [ wikimedia( 'server' ) ]
	},

	// Code which runs in MediaWiki
	{
		files: rootDirs.resources,
		extends: [ wikimedia( 'client', 'jquery', 'mediawiki' ) ]
	},
	{
		files: [ 'resources/**/*.{js,vue}' ],
		rules: {
			'jsdoc/valid-types': 'off'
		}
	},
	{
		files: [ 'resources/**/*.vue' ],
		rules: {
			'arrow-body-style': 'off',
			'vue/multi-word-component-names': 'off',
			'no-restricted-syntax': [
				'error',
				{
					selector: "CallExpression > MemberExpression[object.name='RegExp'][property.name='escape']",
					message: 'RegExp.escape is from 2025, will fail on older browsers'
				}
			]
		}
	},

	// Jest tests
	{
		files: rootDirs.tests,
		extends: [ wikimedia( 'client/common', 'language/es2020', 'jquery', 'mediawiki', 'jest' ) ],
		languageOptions: {
			globals: {
				global: 'writable'
			}
		},
		rules: {
			'compat/compat': [ 'error', 'last 2 chrome versions, last 2 firefox versions' ],
			'jest/no-conditional-expect': 'warn',
			'max-len': 'off'
		}
	}
] );
