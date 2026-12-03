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
	 * If the nonce is refused (403: expired, or the visitor has logged out or
	 * switched user in another tab), get a fresh one once and retry. If there is
	 * no fresh nonce (logged out) or it is refused too, retry once without a nonce
	 * and treat the visitor as a guest from then on.
	 * The server's X-WPPS-Cache-Key header keeps cacheKey in step with the user
	 * the result was actually built for (e.g. after another user logs in in
	 * another tab).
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
						response = String( response ).trim();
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

				// attempt 0: the page's nonce. On a 403, refresh the nonce and make
				// attempt 1. If that is refused with a 403 too, make attempt 2 as a
				// guest (no nonce), like 1.5.1 did. Guests: one attempt, as before.
				var send = function( attempt ) {
					var options = $.extend( {}, settings );
					var sentNonce = api.nonce;
					if ( sentNonce ) {
						options.headers = $.extend( {}, settings.headers, { 'X-WP-Nonce': sentNonce } );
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
							if ( sentNonce && 403 === jqXHR.status ) {
								if ( 0 === attempt ) {
									api.refreshNonce().always( function() {
										send( 1 );
									} );
								} else {
									// The fresh nonce was refused too: search as a guest
									// from now on rather than leave the search hanging.
									api.becomeGuest();
									send( 2 );
								}
								return;
							}
							dfd.reject( jqXHR, textStatus, errorThrown );
						} );
				};

				send( 0 );
				return dfd.promise();
			}
		};

		return api;
	} )( jQuery );
