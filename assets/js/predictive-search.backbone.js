	// An Application object constructor function
	function PSApplication(options) {
		
		// extend this instance with all the options provided
		_.extend(this, options);
		
		// a place to store initializer functions
		this._initializers = jQuery.Deferred();
	};
	
	// Application instance methods go here
	_.extend( PSApplication.prototype, Backbone.Events, {
		addInitializer: function(initializer){
			this._initializers.done(initializer);	
		},
		
		start: function(args){
			// get the complete args list as an array
			args = Array.prototype.slice.call(arguments);
			
			// resolve the initializers promise
			this._initializers.resolveWith(this, args);
			
			// trigger the start event
			this.trigger("start", args);
		}
	});
	
	var wpps_app = new PSApplication();

	/*
	 * Search requests to the wpps/v1 REST routes.
	 *
	 * For a logged-in visitor the page carries wpps_auth (nonce, nonce refresh URL,
	 * cache key); the request then sends the nonce as X-WP-Nonce so WordPress runs
	 * it as that user. Guests have no wpps_auth and send the same request as before.
	 *
	 * If the nonce has expired (403), get a fresh one once and retry. If the visitor
	 * has logged out meanwhile, retry without a nonce and treat them as a guest.
	 * The server's X-WPPS-Cache-Key header keeps cacheKey in step with the user
	 * the result was actually built for (e.g. after logging out in another tab).
	 */
	var wpps_rest = window.wpps_rest = ( function( $ ) {
		var auth = ( typeof window.wpps_auth === 'object' && window.wpps_auth ) ? window.wpps_auth : {};

		var api = {
			nonce: auth.rest_nonce || '',
			nonceUrl: auth.nonce_url || '',
			cacheKey: auth.cache_key || '',

			becomeGuest: function() {
				api.nonce = '';
				api.cacheKey = '';
			},

			refreshNonce: function() {
				var dfd = $.Deferred();
				if ( ! api.nonceUrl ) {
					api.becomeGuest();
					return dfd.resolve().promise();
				}
				$.ajax( { url: api.nonceUrl, type: 'GET', cache: false, dataType: 'text' } )
					.done( function( response ) {
						response = $.trim( response );
						// Core returns the nonce, or "0" when not logged in.
						if ( /^[0-9a-f]{10}$/i.test( response ) ) {
							api.nonce = response;
						} else {
							api.becomeGuest();
						}
					} )
					.fail( function() {
						api.becomeGuest();
					} )
					.always( function() {
						dfd.resolve();
					} );
				return dfd.promise();
			},

			ajax: function( settings ) {
				var dfd = $.Deferred();

				var send = function( isRetry ) {
					var options = $.extend( {}, settings );
					if ( api.nonce ) {
						options.headers = $.extend( {}, settings.headers, { 'X-WP-Nonce': api.nonce } );
					}
					$.ajax( options )
						.done( function( data, textStatus, jqXHR ) {
							// Sent only for requests with a nonce: who the result was built for.
							var builtFor = jqXHR.getResponseHeader( 'X-WPPS-Cache-Key' );
							if ( 'guest' === builtFor ) {
								api.becomeGuest();
							} else if ( builtFor ) {
								api.cacheKey = builtFor;
							}
							dfd.resolve( data, textStatus, jqXHR );
						} )
						.fail( function( jqXHR, textStatus, errorThrown ) {
							if ( ! isRetry && api.nonce && 403 === jqXHR.status ) {
								api.refreshNonce().always( function() {
									send( true );
								} );
								return;
							}
							dfd.reject( jqXHR, textStatus, errorThrown );
						} );
				};

				send( false );
				return dfd.promise();
			}
		};

		return api;
	} )( jQuery );
