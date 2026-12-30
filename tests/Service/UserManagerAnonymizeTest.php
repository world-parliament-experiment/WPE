<?php

namespace Tests\App\Service;

use App\Doctrine\Type\EncryptedStringType;
use App\Entity\User;
use App\Service\UserEncryptionService;
use App\Service\UserManager;
use Doctrine\DBAL\Connection;
use Doctrine\DBAL\DriverManager;
use Doctrine\DBAL\Types\Type;
use Doctrine\ORM\EntityManager;
use Doctrine\ORM\Mapping\UnderscoreNamingStrategy;
use Doctrine\ORM\ORMSetup;
use Doctrine\ORM\Tools\SchemaTool;
use Gedmo\Loggable\Entity\LogEntry;
use PHPUnit\Framework\TestCase;

/**
 * UserManager::anonymizeUser() against the real entity mappings, Doctrine ORM and an in-memory SQLite database.
 */
class UserManagerAnonymizeTest extends TestCase
{
    private EntityManager $em;
    private Connection $conn;

    protected function setUp(): void
    {
        if (!extension_loaded('pdo_sqlite')) {
            $this->markTestSkipped('pdo_sqlite is required');
        }
        if (!Type::hasType(EncryptedStringType::NAME)) {
            Type::addType(EncryptedStringType::NAME, EncryptedStringType::class);
        }
        EncryptedStringType::setEncryptionService(new UserEncryptionService('test-secret-test-secret-test-secret-123'));
        $config = ORMSetup::createAnnotationMetadataConfiguration([
            dirname(__DIR__, 2) . '/src/Entity',
            dirname((new \ReflectionClass(LogEntry::class))->getFileName()),
        ], true, sys_get_temp_dir() . '/wpe-test-proxies');
        $config->setNamingStrategy(new UnderscoreNamingStrategy(CASE_LOWER, true));
        $this->conn = DriverManager::getConnection(['driver' => 'pdo_sqlite', 'memory' => true], $config);
        $this->em = new EntityManager($this->conn, $config);
        (new SchemaTool($this->em))->createSchema($this->em->getMetadataFactory()->getAllMetadata());
    }

    /** Insert a row by entity field names; required columns that are not given get a dummy value. */
    private function insert(string $class, array $fields, array $raw = []): int
    {
        $m = $this->em->getClassMetadata($class);
        $platform = $this->conn->getDatabasePlatform();
        $row = $raw;
        foreach ($m->getFieldNames() as $f) {
            $map = $m->getFieldMapping($f);
            if (!empty($map['id']) && $m->isIdGeneratorIdentity()) {
                continue;
            }
            if (array_key_exists($f, $fields)) {
                $v = $fields[$f];
            } elseif (!empty($map['nullable'])) {
                continue;
            } else {
                switch ($map['type']) {
                    case 'integer': case 'smallint': case 'bigint': $v = 0; break;
                    case 'boolean': $v = false; break;
                    case 'datetime': case 'date': $v = new \DateTime(); break;
                    case 'array': case 'json': $v = []; break;
                    default: $v = $f === 'slug' ? uniqid('s') : 'x';
                }
            }
            $row[$m->getColumnName($f)] = $v === null ? null : Type::getType($map['type'])->convertToDatabaseValue($v, $platform);
        }
        foreach ($fields as $f => $v) {
            if ($m->hasAssociation($f)) {
                $row[$m->getSingleAssociationJoinColumnName($f)] = $v;
            }
        }
        $this->conn->insert($m->getTableName(), $row);

        return (int) $this->conn->lastInsertId();
    }

    private function rows(string $sql, array $params = []): int
    {
        return (int) $this->conn->fetchOne($sql, $params);
    }

    public function testAnonymizesPersonalDataAndKeepsSharedRecords(): void
    {
        $em = $this->em;
        $conn = $this->conn;
        $avatarDir = sys_get_temp_dir() . '/wpe-avatars-' . uniqid() . '/';
        mkdir($avatarDir);

        $alice = $this->insert(User::class, [
            'username' => 'alice', 'usernameCanonical' => 'alice', 'firstname' => 'Alice', 'lastname' => 'Smith',
            'email' => 'alice@example.org', 'emailCanonical' => 'alice@example.org', 'mobileNumber' => '+491701112223',
            'otp' => '123456', 'verifiedAt' => new \DateTime(), 'gender' => 'f', 'birthday' => new \DateTime('1990-01-01'),
            'country' => 'DE', 'city' => 'Berlin', 'consents' => 1, 'registeredAt' => new \DateTime('2024-01-01'),
            'enabled' => true, 'password' => '$2y$13$hash', 'roles' => ['ROLE_ADMIN'], 'lastLogin' => new \DateTime(),
            'description' => 'About me', 'confirmationToken' => 'tok',
        ]);
        $bob = $this->insert(User::class, [
            'username' => 'bob', 'usernameCanonical' => 'bob', 'firstname' => 'Bob', 'lastname' => 'Jones',
            'email' => 'bob@example.org', 'enabled' => true, 'registeredAt' => new \DateTime(), 'roles' => [],
        ]);
        $cat = $this->insert(\App\Entity\Category::class, ['name' => 'Peace']);
        $this->conn->insert('user_category_subscription', ['user_id' => $alice, 'category_id' => $cat]);
        $this->conn->insert('user_category_subscription', ['user_id' => $bob, 'category_id' => $cat]);
        $ini = $this->insert(\App\Entity\Initiative::class, ['title' => 'World parliament', 'category' => $cat, 'createdBy' => $alice]);
        $comment = $this->insert(\App\Entity\Comment::class, ['initiative' => $ini, 'createdBy' => $alice, 'message' => 'Hello']);
        $open = $this->insert(\App\Entity\Voting::class, ['initiative' => $ini, 'type' => 1, 'state' => 1]);
        $done = $this->insert(\App\Entity\Voting::class, ['initiative' => $ini, 'type' => 0, 'state' => 2]);
        $voteOpenA = $this->insert(\App\Entity\Vote::class, ['voting' => $open, 'user' => $alice, 'value' => 'enc']);
        $voteDoneA = $this->insert(\App\Entity\Vote::class, ['voting' => $done, 'user' => $alice, 'value' => 'enc']);
        $voteOpenB = $this->insert(\App\Entity\Vote::class, ['voting' => $open, 'user' => $bob, 'value' => 'enc']);
        $this->insert(\App\Entity\Delegation::class, ['user' => $alice, 'truster' => $bob]);
        $this->insert(\App\Entity\Delegation::class, ['user' => $bob, 'truster' => $alice]);
        $this->insert(\App\Entity\Favourite::class, ['user' => $alice, 'friend' => $bob]);
        $this->insert(\App\Entity\Favourite::class, ['user' => $bob, 'friend' => $alice]);
        $bobsOwn = $this->insert(\App\Entity\Favourite::class, ['user' => $bob]);
        $this->insert(\App\Entity\UserImage::class, ['user' => $alice, 'imageType' => 1, 'path' => "{$alice}_avatar.png", 'contentType' => 'image/png']);
        $this->insert(\App\Entity\UserImage::class, ['user' => $bob, 'imageType' => 1, 'path' => "{$bob}_avatar.png", 'contentType' => 'image/png']);
        foreach (["{$alice}_avatar.png", "{$alice}_old.png", "{$bob}_avatar.png"] as $f) file_put_contents($avatarDir . $f, 'png');
        $this->insert(\App\Entity\DirectVoter::class, ['voting' => $done, 'user' => $alice, 'weight' => 1], ['type' => 1]);
        $this->insert(LogEntry::class, ['action' => 'update', 'loggedAt' => new \DateTime(), 'objectId' => (string) $comment, 'objectClass' => 'App\Entity\Comment', 'version' => 1, 'username' => 'alice']);
        $this->insert(LogEntry::class, ['action' => 'update', 'loggedAt' => new \DateTime(), 'objectId' => (string) $comment, 'objectClass' => 'App\Entity\Comment', 'version' => 2, 'username' => 'bob']);

        $em->clear();
        $manager = new UserManager($em, $avatarDir);
        $this->assertTrue($manager->anonymizeUser($em->find(User::class, $alice)));
        $em->clear();

        $u = $em->find(User::class, $alice);
        $this->assertSame("Deleted user #$alice", $u->getUsername());
        $this->assertTrue($u->isAnonymized());
        $this->assertSame('Deleted user', (string) $u);
        $this->assertSame("deleted-$alice@invalid", $u->getEmail());
        $row = $conn->fetchAssociative('SELECT * FROM fos_user WHERE id = ?', [$alice]);
        foreach (['mobile_number', 'otp', 'verified_at', 'gender', 'birthday', 'country', 'city', 'description', 'password', 'salt', 'confirmation_token', 'last_login', 'ai_persona'] as $column) {
            $this->assertNull($row[$column], $column);
        }
        $this->assertFalse($u->isEnabled());
        $this->assertSame(['ROLE_USER'], $u->getRoles());

        $this->assertSame(0, $this->rows('SELECT count(*) FROM user_category_subscription WHERE user_id = ?', [$alice]));
        $this->assertSame(1, $this->rows('SELECT count(*) FROM user_category_subscription WHERE user_id = ?', [$bob]));
        $this->assertSame(0, $this->rows('SELECT count(*) FROM delegation'));
        $this->assertSame(1, $this->rows('SELECT count(*) FROM favourite WHERE id = ?', [$bobsOwn]));
        $this->assertSame(1, $this->rows('SELECT count(*) FROM favourite'));
        $this->assertSame(0, $this->rows('SELECT count(*) FROM vote WHERE id = ?', [$voteOpenA]), 'vote in running voting withdrawn');
        $this->assertSame(1, $this->rows('SELECT count(*) FROM vote WHERE id = ? AND user_id IS NULL', [$voteDoneA]));
        $this->assertSame(1, $this->rows('SELECT count(*) FROM vote WHERE id = ? AND user_id = ?', [$voteOpenB, $bob]));
        $this->assertSame(0, $this->rows('SELECT count(*) FROM user_image WHERE user_id = ?', [$alice]));
        $this->assertSame(1, $this->rows('SELECT count(*) FROM user_image WHERE user_id = ?', [$bob]));
        $this->assertFileDoesNotExist($avatarDir . "{$alice}_avatar.png");
        $this->assertFileDoesNotExist($avatarDir . "{$alice}_old.png");
        $this->assertFileExists($avatarDir . "{$bob}_avatar.png");
        $this->assertSame(1, $this->rows('SELECT count(*) FROM initiative WHERE id = ? AND created_by = ?', [$ini, $alice]));
        $this->assertSame(1, $this->rows('SELECT count(*) FROM comment WHERE id = ? AND created_by = ?', [$comment, $alice]));
        $this->assertSame(1, $this->rows('SELECT count(*) FROM voter WHERE user_id = ?', [$alice]));
        $this->assertSame(0, $this->rows("SELECT count(*) FROM ext_log_entries WHERE username = 'alice'"));
        $this->assertSame(1, $this->rows('SELECT count(*) FROM ext_log_entries WHERE username = ?', ["Deleted user #$alice"]));
        $this->assertSame(1, $this->rows("SELECT count(*) FROM ext_log_entries WHERE username = 'bob'"));
        $this->assertSame('bob@example.org', $em->find(User::class, $bob)->getEmail());
        $this->assertFalse($manager->anonymizeUser($em->find(User::class, $alice)), 'already anonymised');
    }

    public function testWorksWithoutChangeLogTableAndRelations(): void
    {
        $this->conn->executeStatement('DROP TABLE ext_log_entries');
        $carol = $this->insert(User::class, ['username' => 'carol', 'firstname' => 'C', 'lastname' => 'D', 'email' => 'c@example.org', 'enabled' => true, 'registeredAt' => new \DateTime(), 'roles' => []]);
        $this->assertTrue((new UserManager($this->em))->anonymizeUser($this->em->find(User::class, $carol)));
    }
}
