import { describe, expect, it } from 'vitest';
import { amzDate, signS3Get, uriEncode } from './sigv4';

/**
 * The worked examples from the S3 documentation ("Signature Calculations
 * for the Authorization Header", AWS Signature Version 4): their published
 * credentials, request and expected signature.
 */
const creds = { accessKeyId: 'AKIAIOSFODNN7EXAMPLE', secretAccessKey: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY' };
const at = new Date('2013-05-24T00:00:00Z');

describe('S3 Signature Version 4', () => {
  it('signs the documented GET Object example', () => {
    const headers = signS3Get(new URL('https://examplebucket.s3.amazonaws.com/test.txt'), 'us-east-1', creds, at, { range: 'bytes=0-9' });
    expect(headers.authorization).toBe(
      'AWS4-HMAC-SHA256 Credential=AKIAIOSFODNN7EXAMPLE/20130524/us-east-1/s3/aws4_request, ' +
        'SignedHeaders=host;range;x-amz-content-sha256;x-amz-date, ' +
        'Signature=f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41',
    );
  });

  it('signs the documented GET Bucket (list objects) example', () => {
    const headers = signS3Get(new URL('https://examplebucket.s3.amazonaws.com/?max-keys=2&prefix=J'), 'us-east-1', creds, at);
    expect(headers.authorization).toContain('Signature=34b48302e7b5fa45bde8084f4b7868a86f0a534bc59db6670ed5711ef69dc6f7');
  });

  it('encodes the way SigV4 needs, and formats the date', () => {
    expect(uriEncode("a b+c/d!*'()", true)).toBe('a%20b%2Bc/d%21%2A%27%28%29');
    expect(uriEncode('a/b')).toBe('a%2Fb');
    expect(amzDate(at)).toBe('20130524T000000Z');
  });
});
