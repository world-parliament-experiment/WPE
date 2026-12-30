<?php

namespace App\Service;

use Doctrine\ORM\EntityManagerInterface;
use Doctrine\DBAL\Exception\ForeignKeyConstraintViolationException;
use App\Entity\User;
use App\Enum\VotingEnum;

class UserManager
{
    private $entityManager;
    private $avatarDir;

    public function __construct(EntityManagerInterface $entityManager, ?string $avatarDir = null)
    {
        $this->entityManager = $entityManager;
        $this->avatarDir = $avatarDir;
    }

    /**
     * Right to erasure (GDPR Art. 17) without breaking the records others rely on: the account row stays as
     * "Deleted user #<id>" so initiatives, comments and voter records keep pointing somewhere, but every
     * personal field is overwritten and everything that only concerns this person is removed:
     * favourites/friends, delegations in both directions, topic subscriptions, avatars (rows and files),
     * votes in votings that are still running, the user link of all other votes, and the username in the
     * old change log (ext_log_entries). The account can no longer sign in.
     *
     * Returns false if the account was already anonymised.
     */
    public function anonymizeUser(User $user): bool
    {
        if ($user->isAnonymized()) {
            return false;
        }
        $em = $this->entityManager;
        $id = $user->getId();
        $oldUsername = $user->getUsername();
        $hasChangeLog = $em->getConnection()->createSchemaManager()->tablesExist(['ext_log_entries']);
        $avatarFiles = [];

        $em->wrapInTransaction(function (EntityManagerInterface $em) use ($user, $id, $oldUsername, $hasChangeLog, &$avatarFiles) {
            $anonymous = User::ANONYMIZED_PREFIX . $id;
            $user->setUsername($anonymous);
            $user->setUsernameCanonical(mb_strtolower($anonymous));
            $user->setFirstname('Deleted');
            $user->setLastname('user');
            $user->setEmail('deleted-' . $id . '@invalid');
            $user->setEmailCanonical('deleted-' . $id . '@invalid');
            $user->setMobileNumber(null);
            $user->setOtp(null);
            $user->setVerifiedAt(null);
            $user->setExpireAt(null);
            $user->setGender(null);
            $user->setBirthday(null);
            $user->setCountry(null);
            $user->setCity(null);
            $user->setDescription(null);
            $user->setAiPersona(null);
            $user->setConsents(0);
            $user->setEnabled(false);
            $user->setSalt(null);
            $user->setPassword(null);
            $user->setConfirmationToken(null);
            $user->setPasswordRequestedAt(null);
            $user->setRoles([]);
            $user->setLastLogin(null);
            $user->getSubscribedCategories()->clear();
            $em->flush();

            $em->createQuery('DELETE FROM App\Entity\Favourite f WHERE f.user = :user OR f.friend = :user')
                ->setParameter('user', $user)
                ->execute();
            $em->createQuery('DELETE FROM App\Entity\Delegation d WHERE d.user = :user OR d.truster = :user')
                ->setParameter('user', $user)
                ->execute();

            // Votes in running votings are withdrawn; finished results are stored on the voting itself.
            $running = $em->createQuery('SELECT v.id FROM App\Entity\Voting v WHERE v.state IN (:states)')
                ->setParameter('states', [VotingEnum::STATE_WAITING, VotingEnum::STATE_OPEN])
                ->getSingleColumnResult();
            if ($running) {
                $em->createQuery('DELETE FROM App\Entity\Vote v WHERE v.user = :user AND v.voting IN (:running)')
                    ->setParameter('user', $user)
                    ->setParameter('running', $running)
                    ->execute();
            }
            $em->createQuery('UPDATE App\Entity\Vote v SET v.user = NULL WHERE v.user = :user')
                ->setParameter('user', $user)
                ->execute();

            $avatarFiles = $em->createQuery('SELECT i.path FROM App\Entity\UserImage i WHERE i.user = :user')
                ->setParameter('user', $user)
                ->getSingleColumnResult();
            $em->createQuery('DELETE FROM App\Entity\UserImage i WHERE i.user = :user')
                ->setParameter('user', $user)
                ->execute();

            if ($hasChangeLog && $oldUsername !== null && $oldUsername !== '') {
                $em->createQuery('UPDATE Gedmo\Loggable\Entity\LogEntry l SET l.username = :anonymous WHERE l.username = :old')
                    ->setParameter('anonymous', $anonymous)
                    ->setParameter('old', $oldUsername)
                    ->execute();
            }
        });

        // Files only after the database changes are committed.
        if ($this->avatarDir) {
            foreach ($avatarFiles as $path) {
                if ($path !== null && $path !== '' && strpos($path, '..') === false) {
                    @unlink($this->avatarDir . $path);
                }
            }
            foreach (glob($this->avatarDir . $id . '_*') ?: [] as $file) {
                @unlink($file);
            }
        }

        return true;
    }

    public function createUser()
    {
        $user = new User();
        // $user->setUsername($username);
        // $user->setPassword($password);
        // $user->setEmail($email);

        // $this->entityManager->persist($user);
        // $this->entityManager->flush();

        return $user;
    }

    public function updateUser(User $user)
    {
        $this->entityManager->persist($user);
        $this->entityManager->flush();
    }

    public function deleteUser(User $user)
    {
        $this->entityManager->remove($user);
        $this->entityManager->flush();
    }

    public function getUserById($id)
    {
        return $this->entityManager->getRepository(User::class)->find($id);
    }

    public function getUserByUsername($username)
    {
        return $this->entityManager->getRepository(User::class)->findOneBy(['username' => $username]);
    }

    public function getAllUsers()
    {
        return $this->entityManager->getRepository(User::class)->findAll();
    }
    public function findUserByEmail($email)
    {
        return $this->entityManager->getRepository(User::class)->findOneByEmail($email);
    }

    public function findUserByConfirmationToken($token)
    {
        return $this->entityManager->getRepository(User::class)->findOneByConfirmationToken($token);
    }

    /**
     * Finds all users that are not enabled, have never logged in,
     * are not AI agents, have no activity or foreign key references,
     * and satisfy the OTP/registration age requirements:
     * - If OTP was requested (expireAt is set): expireAt must be at least 12 months ago.
     * - If OTP was never requested (expireAt is null): registeredAt must be older than 1 week.
     *
     * @param \DateTimeInterface|null $now Optional reference time (defaults to current time)
     * @return User[]
     */
    public function findInactiveUsersWithoutActivity(?\DateTimeInterface $now = null): array
    {
        $refTime = $now ?? new \DateTime();
        $twelveMonthsAgo = (clone $refTime)->modify('-12 months');
        $oneWeekAgo = (clone $refTime)->modify('-1 week');

        $dql = 'SELECT u FROM App\Entity\User u
            WHERE u.enabled = false
              AND u.lastLogin IS NULL
              AND (u.isAi = false OR u.isAi IS NULL)
              AND (
                  (u.expireAt IS NOT NULL AND u.expireAt <= :twelveMonthsAgo)
                  OR
                  (u.expireAt IS NULL AND (u.registeredAt IS NULL OR u.registeredAt <= :oneWeekAgo))
              )
              AND NOT EXISTS (SELECT 1 FROM App\Entity\Comment c WHERE c.createdBy = u OR c.updatedBy = u)
              AND NOT EXISTS (SELECT 1 FROM App\Entity\Initiative i WHERE i.createdBy = u OR i.updatedBy = u)
              AND NOT EXISTS (SELECT 1 FROM App\Entity\Vote v WHERE v.user = u)
              AND NOT EXISTS (SELECT 1 FROM App\Entity\Voter vt WHERE vt.user = u)
              AND NOT EXISTS (SELECT 1 FROM App\Entity\Delegation d WHERE d.user = u OR d.truster = u)
              AND NOT EXISTS (SELECT 1 FROM App\Entity\Favourite f WHERE f.user = u OR f.friend = u)
              AND NOT EXISTS (SELECT 1 FROM App\Entity\UserImage ui WHERE ui.user = u)';

        return $this->entityManager->createQuery($dql)
            ->setParameter('twelveMonthsAgo', $twelveMonthsAgo)
            ->setParameter('oneWeekAgo', $oneWeekAgo)
            ->getResult();
    }

    /**
     * Deletes all users that are not enabled, have never logged in,
     * are not AI agents, and have no activity or foreign key references.
     *
     * @param \DateTimeInterface|null $now Optional reference time (defaults to current time)
     * @return int The number of deleted users
     */
    public function deleteInactiveUsers(?\DateTimeInterface $now = null): int
    {
        $users = $this->findInactiveUsersWithoutActivity($now);
        $deletedCount = 0;

        foreach ($users as $user) {
            /** @var User $user */
            $user->getSubscribedCategories()->clear();
            $this->entityManager->remove($user);
            $deletedCount++;
        }

        if ($deletedCount > 0) {
            try {
                $this->entityManager->flush();
            } catch (ForeignKeyConstraintViolationException $e) {
                return 0;
            }
        }

        return $deletedCount;
    }

}